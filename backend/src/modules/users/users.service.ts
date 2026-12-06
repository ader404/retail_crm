import { Injectable, ConflictException, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PasswordPolicyService } from '../auth/password-policy.service';
import { AuditService } from '../audit/audit.service';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Guard against privilege escalation: only a SUPER_ADMIN may create, modify,
   * reset the password of, or deactivate a SUPER_ADMIN account.
   */
  private assertCanManageSuperAdmin(actorRole: string, targetRole: string) {
    if (actorRole === 'SUPER_ADMIN') return;
    if (targetRole === 'SUPER_ADMIN') {
      throw new ForbiddenException('Only a SUPER_ADMIN can manage SUPER_ADMIN accounts');
    }
  }

  async create(dto: CreateUserDto, actor?: { id: string; role: string }) {
    if (actor) this.assertCanManageSuperAdmin(actor.role, dto.role);
    const exists = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (exists) throw new ConflictException('Email already in use');

    // Enforce the same password policy as login-side password changes.
    this.passwordPolicy.validatePasswordStrength(dto.password);
    const hashed = await bcrypt.hash(dto.password, 12);
    const { password: _pw, ...data } = dto as any;
    const user = await this.prisma.user.create({
      data: { ...data, password: hashed },
    });
    const { password: _, ...result } = user;
    if (actor) {
      await this.audit.log(actor.id, 'USER_CREATED', 'User', user.id, { email: user.email, role: user.role });
    }
    return result;
  }

  async findAll() {
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    return users.map(({ password: _, ...u }) => u);
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    const { password: _, ...result } = user;
    return result;
  }

  async update(id: string, dto: UpdateUserDto, actor?: { id: string; role: string }) {
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    const newRole = (dto as any).role ?? target.role;
    if (actor) this.assertCanManageSuperAdmin(actor.role, newRole);

    let data: any = { ...dto };
    if (dto.password) {
      this.passwordPolicy.validatePasswordStrength(dto.password);
      data.password = await bcrypt.hash(dto.password, 12);
      data.passwordChangedAt = new Date();
      data.mustChangePassword = false;
    }

    const user = await this.prisma.user.update({
      where: { id },
      data,
    });
    const { password: _, ...result } = user;
    if (actor) {
      await this.audit.log(actor.id, 'USER_UPDATED', 'User', id, {
        email: user.email,
        roleChanged: (dto as any).role ? target.role + ' -> ' + newRole : false,
        passwordChanged: Boolean(dto.password),
      });
    }
    return result;
  }

  async remove(id: string, actor?: { id: string; role: string }) {
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (actor) this.assertCanManageSuperAdmin(actor.role, target.role);

    // Never allow deactivating the last active SUPER_ADMIN — that would lock
    // every privileged action out of the system permanently.
    if (target.role === 'SUPER_ADMIN' && target.isActive) {
      const activeSuperAdmins = await this.prisma.user.count({
        where: { role: 'SUPER_ADMIN', isActive: true },
      });
      if (activeSuperAdmins <= 1) {
        throw new BadRequestException('Cannot deactivate the last SUPER_ADMIN account');
      }
    }

    const user = await this.prisma.user.update({ where: { id }, data: { isActive: false } });
    if (actor) {
      await this.audit.log(actor.id, 'USER_DEACTIVATED', 'User', id, { email: user.email });
    }
    const { password: _, ...result } = user;
    return result;
  }
}
