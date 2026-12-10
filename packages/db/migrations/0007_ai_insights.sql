CREATE TABLE `insight_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`status` text NOT NULL,
	`snapshot` text NOT NULL,
	`report` text,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `idx_insight_runs_created_at` ON `insight_runs` (`created_at`);