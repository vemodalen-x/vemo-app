CREATE TABLE `cloud_operation` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`day` text NOT NULL,
	`actor` text NOT NULL,
	`kind` text NOT NULL,
	`units` integer NOT NULL,
	`state` text NOT NULL,
	`started_at` integer NOT NULL,
	`lease_until` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`model` text,
	`requested_size` text,
	`failure` text
);
--> statement-breakpoint
CREATE INDEX `cloud_operation_usage` ON `cloud_operation` (`day`,`actor`);--> statement-breakpoint
CREATE INDEX `cloud_operation_active` ON `cloud_operation` (`state`,`lease_until`);--> statement-breakpoint
CREATE INDEX `cloud_operation_expiry` ON `cloud_operation` (`expires_at`);