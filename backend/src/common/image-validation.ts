import { BadRequestException } from '@nestjs/common'
import { extname } from 'path'

type ImageFormat = {
  mimeType: string
  extension: string
  acceptedExtensions: string[]
  matches: (buffer: Buffer) => boolean
}

const imageFormats: ImageFormat[] = [
  {
    mimeType: 'image/jpeg',
    extension: '.jpg',
    acceptedExtensions: ['.jpg', '.jpeg'],
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  {
    mimeType: 'image/png',
    extension: '.png',
    acceptedExtensions: ['.png'],
    matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mimeType: 'image/gif',
    extension: '.gif',
    acceptedExtensions: ['.gif'],
    matches: (buffer) => buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6)),
  },
  {
    mimeType: 'image/webp',
    extension: '.webp',
    acceptedExtensions: ['.webp'],
    matches: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  },
]

function normalizeMimeType(mimeType: string): string {
  return mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase()
}

export function isSupportedImageMetadata(mimeType: string, originalName: string): boolean {
  const normalizedMimeType = normalizeMimeType(mimeType)
  const extension = extname(originalName).toLowerCase()
  return imageFormats.some((format) =>
    format.mimeType === normalizedMimeType && format.acceptedExtensions.includes(extension),
  )
}

export function validateImageFile(
  buffer: Buffer,
  mimeType: string,
  originalName: string,
): { mimeType: string; extension: string } {
  const format = imageFormats.find((candidate) => candidate.matches(buffer))
  if (!format) throw new BadRequestException('Invalid image file format')
  if (!isSupportedImageMetadata(mimeType, originalName) || normalizeMimeType(mimeType) !== format.mimeType) {
    throw new BadRequestException('Image content does not match its MIME type or file extension')
  }
  return { mimeType: format.mimeType, extension: format.extension }
}
