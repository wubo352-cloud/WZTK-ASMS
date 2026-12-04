ALTER TABLE `project_stages`
    ADD COLUMN `expected_end_on` DATE NULL,
    ADD COLUMN `owner_id` CHAR(36) NULL,
    ADD COLUMN `blocker` TEXT NULL,
    ADD COLUMN `next_action` TEXT NULL,
    ADD COLUMN `acceptance_evidence` TEXT NULL,
    ADD INDEX `project_stages_owner_id_idx`(`owner_id`);

ALTER TABLE `project_stages` ADD CONSTRAINT `project_stages_owner_id_fkey`
    FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `issues`
    ADD COLUMN `equipment` VARCHAR(120) NULL,
    ADD COLUMN `station` VARCHAR(120) NULL;

CREATE TABLE `attachment_contents` (
    `attachment_id` CHAR(36) NOT NULL,
    `bytes` LONGBLOB NOT NULL,
    PRIMARY KEY (`attachment_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `attachment_contents` ADD CONSTRAINT `attachment_contents_attachment_id_fkey`
    FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `issue_reminder_reads` (
    `user_id` CHAR(36) NOT NULL,
    `reminder_key` VARCHAR(160) NOT NULL,
    `read_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`user_id`, `reminder_key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `issue_reminder_reads` ADD CONSTRAINT `issue_reminder_reads_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
