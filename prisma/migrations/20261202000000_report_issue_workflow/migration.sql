ALTER TABLE `issues`
    ADD COLUMN `next_step` TEXT NULL,
    ADD COLUMN `source_daily_report_id` CHAR(36) NULL;

CREATE TABLE `daily_report_issues` (
    `daily_report_id` CHAR(36) NOT NULL,
    `issue_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_by` CHAR(36) NULL,

    INDEX `daily_report_issues_issue_id_idx`(`issue_id`),
    PRIMARY KEY (`daily_report_id`, `issue_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `daily_report_issues` ADD CONSTRAINT `daily_report_issues_daily_report_id_fkey`
    FOREIGN KEY (`daily_report_id`) REFERENCES `daily_reports`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `daily_report_issues` ADD CONSTRAINT `daily_report_issues_issue_id_fkey`
    FOREIGN KEY (`issue_id`) REFERENCES `issues`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
