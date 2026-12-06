import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

export interface LicenseData {
  licenseKey: string;
  licenseId?: string;
  product: string;
  policy: string;
  issuedAt: number;
  expiresAt: number | null;
  features: string[];
  maxDevices: number;
  deviceFingerprint?: string;
  signature?: string;
  validatedAt?: number;
}

export interface LicenseValidationResult {
  valid: boolean;
  license?: LicenseData;
  error?: string;
}

@Injectable()
export class LicenseService {
  private publicKey: Buffer;
  private readonly CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days (offline grace)
  private readonly REVALIDATE_TTL = 24 * 60 * 60 * 1000; // re-check online at most daily
  private cachedLicense: LicenseValidationResult | null = null;
  private cacheTimestamp = 0;

  /**
   * Skips license validation in two cases only:
   *  - local development: SKIP_LICENSE_CHECK=true (ignored in production);
   *  - the vendor's own hosted server: HOSTED_DEPLOYMENT=true. Never set this on
   *    a customer's desktop install, it turns licensing off.
   */
  private isDevBypass(): boolean {
    if (process.env.HOSTED_DEPLOYMENT === 'true') return true;
    return process.env.SKIP_LICENSE_CHECK === 'true' && process.env.NODE_ENV !== 'production';
  }

  constructor(private configService: ConfigService) {
    if (this.isDevBypass()) {
      this.publicKey = Buffer.alloc(0);
      return;
    }
    const keyBase64 = this.configService.get<string>('LICENSE_PUBLIC_KEY');
    if (!keyBase64) {
      throw new Error('LICENSE_PUBLIC_KEY not configured');
    }
    this.publicKey = Buffer.from(keyBase64, 'base64');
  }

  /**
   * Validate license - checks signature (offline) or validates online (Keygen)
   */
  async validateLicense(deviceFingerprint?: string): Promise<LicenseValidationResult> {
    if (this.isDevBypass()) {
      return {
        valid: true,
        license: {
          licenseKey: 'DEV',
          product: 'ADERUIX POS (dev)',
          policy: 'dev',
          issuedAt: Date.now(),
          expiresAt: null,
          features: ['pos', 'reports', 'inventory', 'users'],
          maxDevices: 1,
        },
      };
    }

    // Check cache first
    if (this.cachedLicense && Date.now() - this.cacheTimestamp < this.CACHE_TTL) {
      return this.cachedLicense;
    }

    try {
      const licenseData = await this.readLicenseFile();
      if (!licenseData) {
        return this.cacheResult({ valid: false, error: 'No license file found' });
      }

      // If license has a signature, verify it (offline signed license)
      if (licenseData.signature) {
        if (!this.verifySignature(licenseData)) {
          return this.cacheResult({ valid: false, error: 'Invalid license signature' });
        }

        // Check expiry
        if (licenseData.expiresAt && Date.now() > licenseData.expiresAt) {
          return this.cacheResult({ valid: false, error: 'License expired' });
        }

        // Check device fingerprint if bound
        if (licenseData.deviceFingerprint && deviceFingerprint) {
          if (licenseData.deviceFingerprint !== deviceFingerprint) {
            return this.cacheResult({ valid: false, error: 'License bound to different device' });
          }
        }

        return this.cacheResult({ valid: true, license: licenseData });
      }

      // If license has licenseKey but no signature, validate online via Keygen
      if (licenseData.licenseKey) {
        // Fast path: a recently validated activation is trusted locally so normal
        // restarts do not wait on the license server. It is revalidated at most
        // once per REVALIDATE_TTL.
        if (this.isRecentlyValidated(licenseData, deviceFingerprint)) {
          return this.cacheResult({ valid: true, license: licenseData });
        }

        const onlineResult = await this.validateOnline(licenseData.licenseKey);
        if (onlineResult.valid) {
          // Update local license with online data (expiry, features, etc.)
          const updatedLicense = {
            ...licenseData,
            ...onlineResult.license,
            deviceFingerprint: licenseData.deviceFingerprint || deviceFingerprint,
            validatedAt: Date.now(),
          };
          await this.writeLicenseFile(updatedLicense);
          return this.cacheResult({ valid: true, license: updatedLicense });
        }

        // Offline grace: if the license server is unreachable but this device
        // already activated the license and it has not expired, keep running so
        // that the app works offline (as promised during activation).
        if (this.isConnectivityError(onlineResult.error) && this.isWithinOfflineGrace(licenseData, deviceFingerprint)) {
          return this.cacheResult({ valid: true, license: licenseData });
        }

        return this.cacheResult(onlineResult);
      }

      return this.cacheResult({ valid: false, error: 'Invalid license format' });
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  /**
   * Validate license via Keygen API (online check)
   */
  async validateOnline(licenseKey: string): Promise<LicenseValidationResult> {
    const keygenUrl = this.configService.get<string>('KEYGEN_API_URL') || 'https://api.keygen.sh';
    const accountId = this.configService.get<string>('KEYGEN_ACCOUNT_ID');
    const apiToken = this.configService.get<string>('KEYGEN_API_TOKEN');

    if (!accountId || !apiToken) {
      return { valid: false, error: 'License server not configured' };
    }

    try {
      const resource = await this.resolveKeygenLicense(keygenUrl, accountId, apiToken, licenseKey);
      if (!resource) {
        return { valid: false, error: 'License not found' };
      }

      const attrs = resource.attributes || {};
      const status = String(attrs.status || '').toUpperCase();

      if (['EXPIRED', 'SUSPENDED', 'REVOKED', 'BANNED'].includes(status)) {
        return { valid: false, error: `License ${status.toLowerCase()}` };
      }

      // Check suspended/revoked
      if (attrs.suspended) {
        return { valid: false, error: 'License suspended' };
      }

      // Check expiry
      if (attrs.expiry && Date.now() > new Date(attrs.expiry).getTime()) {
        return { valid: false, error: 'License expired' };
      }

      return { valid: true, license: this.parseKeygenLicense(resource) };
    } catch (err) {
      return { valid: false, error: `Online validation failed: ${err.message}` };
    }
  }

  /**
   * Resolve a license key to its Keygen resource. Tries the embedded license id
   * first (JSON-payload cryptographic keys) and then the account's `?key=`
   * filter, which matches any key format including `ED25519_SIGN` keys whose
   * payload is the plain license key.
   */
  private async resolveKeygenLicense(keygenUrl: string, accountId: string, apiToken: string, licenseKey: string): Promise<any | null> {
    const headers = {
      Accept: 'application/vnd.api+json',
      Authorization: `Bearer ${apiToken}`,
    };

    const licenseId = this.resolveKeygenLicenseId(licenseKey);
    if (licenseId) {
      const response = await this.fetchWithTimeout(`${keygenUrl}/v1/accounts/${accountId}/licenses/${licenseId}`, { headers });
      if (response.ok) {
        return (await response.json()).data;
      }
      if (response.status !== 404) {
        throw new Error(`Keygen API error: ${response.status}`);
      }
    }

    const response = await this.fetchWithTimeout(
      `${keygenUrl}/v1/accounts/${accountId}/licenses?limit=100&key=${encodeURIComponent(licenseKey)}`,
      { headers },
    );
    if (!response.ok) {
      throw new Error(`Keygen API error: ${response.status}`);
    }
    const data = await response.json();
    const list = Array.isArray(data.data) ? data.data : [];
    // Exact match only: falling back to the first license in the account would
    // let an arbitrary key validate against a different, valid license.
    const resource = list.find((l: any) => l.attributes?.key === licenseKey) || null;
    return resource;
  }

  private decodeBase64Url(value: string): Buffer {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return Buffer.from(padded, 'base64');
  }

  /**
   * Resolve a Keygen cryptographic license key to its license id. Cryptographic
   * keys are `key/<base64url(payload)>.<base64url(signature)>` and embed the
   * license id in the payload; a plain UUID key is used as-is.
   */
  private resolveKeygenLicenseId(licenseKey: string): string | null {
    const body = licenseKey.startsWith('key/') ? licenseKey.slice(4) : licenseKey;
    const parts = body.split('.');
    if (parts.length === 2) {
      try {
        const payload = JSON.parse(this.decodeBase64Url(parts[0]).toString('utf8'));
        if (payload?.license?.id) {
          return payload.license.id as string;
        }
      } catch {
        // Not a cryptographic key; fall through.
      }
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body)) {
      return body;
    }
    return null;
  }

  private isConnectivityError(error?: string): boolean {
    if (!error) return false;
    return /fetch failed|network|enotfound|econnrefused|etimedout|eai_again|timeout|socket|abort/i.test(error);
  }

  private isWithinOfflineGrace(license: LicenseData, deviceFingerprint?: string): boolean {
    if (license.expiresAt && Date.now() > license.expiresAt) return false;
    if (license.deviceFingerprint && deviceFingerprint && license.deviceFingerprint !== deviceFingerprint) {
      return false;
    }
    const validatedAt = license.validatedAt || license.issuedAt || 0;
    return Date.now() - validatedAt < this.CACHE_TTL;
  }

  private isRecentlyValidated(license: LicenseData, deviceFingerprint?: string): boolean {
    if (license.expiresAt && Date.now() > license.expiresAt) return false;
    if (license.deviceFingerprint && deviceFingerprint && license.deviceFingerprint !== deviceFingerprint) {
      return false;
    }
    const validatedAt = license.validatedAt || 0;
    return Date.now() - validatedAt < this.REVALIDATE_TTL;
  }

  private async fetchWithTimeout(url: string, options: any = {}, timeoutMs = 10000): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Activate license - called during setup wizard
   */
  async activateLicense(licenseKey: string, deviceFingerprint: string): Promise<LicenseValidationResult> {
    // First try online validation
    const onlineResult = await this.validateOnline(licenseKey);
    if (!onlineResult.valid) {
      // If offline, try to validate local signed license
      const localResult = await this.validateLicense(deviceFingerprint);
      if (localResult.valid && localResult.license?.licenseKey === licenseKey) {
        return localResult;
      }
      return onlineResult;
    }

    // Save license locally with device binding
    const licenseData: LicenseData = {
      licenseKey,
      product: onlineResult.license?.product || 'ADERUIX POS',
      policy: onlineResult.license?.policy || 'Standard',
      issuedAt: Date.now(),
      expiresAt: onlineResult.license?.expiresAt || Date.now() + 365 * 24 * 60 * 60 * 1000,
      features: onlineResult.license?.features || ['pos', 'reports', 'inventory', 'users'],
      maxDevices: 1,
      deviceFingerprint,
    };

    await this.writeLicenseFile(licenseData);
    this.clearCache();

    return { valid: true, license: licenseData };
  }

  /**
   * Get current license info (for frontend display)
   */
  async getLicenseInfo(): Promise<LicenseValidationResult> {
    const fp = await this.getDeviceFingerprint();
    return this.validateLicense(fp);
  }

  /**
   * Read license from local file
   */
  private async readLicenseFile(): Promise<LicenseData | null> {
    const fs = require('fs');
    const path = require('path');
    const licensePath = this.getLicenseFilePath();

    try {
      const content = fs.readFileSync(licensePath, 'utf8');
      return JSON.parse(content);
    } catch {
      return null;
    }
  }

  /**
   * Write license to local file
   */
  private async writeLicenseFile(data: LicenseData): Promise<void> {
    const fs = require('fs');
    const licensePath = this.getLicenseFilePath();
    fs.writeFileSync(licensePath, JSON.stringify(data, null, 2));
  }

  /**
   * Get license file path - uses env var or defaults to user data directory
   */
  private getLicenseFilePath(): string {
    const path = require('path');
    const customPath = this.configService.get<string>('LICENSE_FILE_PATH');
    if (customPath) {
      return customPath;
    }
    // Default to current working directory for backwards compatibility
    return path.join(process.cwd(), 'license.json');
  }

  /**
   * Verify Ed25519 signature
   */
  private verifySignature(license: LicenseData): boolean {
    const { signature, ...payload } = license as any;
    if (!signature) return false;

    const verifier = crypto.createVerify('ed25519');
    verifier.update(JSON.stringify(payload));
    return verifier.verify(this.publicKey, Buffer.from(signature, 'base64'));
  }

  private parseKeygenLicense(resource: any): LicenseData {
    const attrs = resource.attributes || resource;
    const policyId = resource.relationships?.policy?.data?.id;
    return {
      licenseKey: attrs.key || '',
      licenseId: resource.id,
      product: attrs.name || 'ADERUIX POS',
      policy: policyId || 'Standard',
      issuedAt: attrs.created ? new Date(attrs.created).getTime() : Date.now(),
      expiresAt: attrs.expiry ? new Date(attrs.expiry).getTime() : null,
      features: attrs.metadata?.features || ['pos', 'reports', 'inventory', 'users'],
      maxDevices: typeof attrs.maxMachines === 'number' ? attrs.maxMachines : 1,
      validatedAt: Date.now(),
    };
  }

  private cacheResult(result: LicenseValidationResult): LicenseValidationResult {
    this.cachedLicense = result;
    this.cacheTimestamp = Date.now();
    return result;
  }

  private clearCache(): void {
    this.cachedLicense = null;
    this.cacheTimestamp = 0;
  }

  private async getDeviceFingerprint(): Promise<string> {
    const fingerprint = this.configService.get<string>('DEVICE_FINGERPRINT');
    if (fingerprint) {
      return fingerprint;
    }
    // Fallback: generate a stable fingerprint from machine info
    const os = require('os');
    const crypto = require('crypto');
    const hostname = os.hostname();
    const platform = os.platform();
    const cpus = os.cpus().map(c => c.model).join(',');
    const hash = crypto.createHash('sha256').update(`${hostname}:${platform}:${cpus}`).digest('hex');
    return hash.slice(0, 32);
  }
}