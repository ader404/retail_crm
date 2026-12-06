-- Missing pieces that the Prisma client expects but the earlier migrations
-- never created: IMEI device tracking, the per-user page-access column, and
-- session refresh tokens.

-- AlterTable
ALTER TABLE `users` ADD COLUMN `pageAccess` TEXT NULL;

-- AlterTable
ALTER TABLE `sessions` ADD COLUMN `refreshToken` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `products` ADD COLUMN `trackImei` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `sale_items` ADD COLUMN `imeiDeviceId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `imei_devices` (
    `id` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `imei` VARCHAR(191) NOT NULL,
    `status` ENUM('AVAILABLE', 'SOLD', 'RETURNED') NOT NULL DEFAULT 'AVAILABLE',
    `saleId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `imei_devices_productId_idx`(`productId`),
    INDEX `imei_devices_status_idx`(`status`),
    INDEX `imei_devices_saleId_idx`(`saleId`),
    UNIQUE INDEX `imei_devices_imei_key`(`imei`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `sessions_refreshToken_key` ON `sessions`(`refreshToken`);

-- CreateIndex
CREATE INDEX `sale_items_imeiDeviceId_idx` ON `sale_items`(`imeiDeviceId`);

-- AddForeignKey
ALTER TABLE `imei_devices` ADD CONSTRAINT `imei_devices_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `imei_devices` ADD CONSTRAINT `imei_devices_saleId_fkey` FOREIGN KEY (`saleId`) REFERENCES `sales`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sale_items` ADD CONSTRAINT `sale_items_imeiDeviceId_fkey` FOREIGN KEY (`imeiDeviceId`) REFERENCES `imei_devices`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
