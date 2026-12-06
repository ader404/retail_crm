import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

// Creates or resets an ADMIN. Credentials come from the environment so no
// password is stored in the repository:
//   ADMIN_EMAIL=you@shop.com ADMIN_PASSWORD='a-long-password' ts-node scripts/create-admin.ts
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
    update: { password: hashedPassword },
    create: { email, password: hashedPassword, name: 'Admin', role: 'ADMIN' },
  });

  console.log('User created/updated:', user.email, '| id:', user.id);
  await prisma.$disconnect();
}

createUser().catch((e) => { console.error(e.message); process.exit(1); });
