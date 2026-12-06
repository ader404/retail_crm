import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

// Creates or resets a SUPER_ADMIN. Credentials come from the environment so no
// password is stored in the repository:
//   ADMIN_EMAIL=you@shop.com ADMIN_PASSWORD='a-long-password' ts-node scripts/create-mohamed.ts
const prisma = new PrismaClient();

async function createUser() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters)');
  }
  const hashedPassword = await bcrypt.hash(password, 12);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      password: hashedPassword,
      isActive: true,
      isLocked: false,
      failedLoginAttempts: 0,
    },
    create: {
      email,
      password: hashedPassword,
      name: 'Admin',
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });

  console.log('User created/updated:', user.email, '| role:', user.role, '| id:', user.id);
  await prisma.$disconnect();
}

createUser().catch((e) => { console.error(e.message); process.exit(1); });
