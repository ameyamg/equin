-- singularity:snapshot id=f73b143e-0eee-42a3-8b7e-8d97e722b2ae parents=64408a88-5c86-4b24-a83d-bfae11067de0
-- singularity:supersedes d178c78c
-- singularity:supersedes d178c78c <- c259809f
-- singularity:phase expand
ALTER TABLE "supervisor_event_messages" RENAME TO "background_supervisor_event_messages";
ALTER TABLE "supervisor_event_pending" RENAME TO "background_supervisor_event_pending";
ALTER TABLE "supervisor_event_routes" RENAME TO "background_supervisor_event_routes";
ALTER TABLE "supervisor_event_settings" RENAME TO "background_supervisor_event_settings";
ALTER TABLE "supervisor_roles" RENAME TO "background_supervisors";
ALTER TABLE "background_supervisor_event_messages" DROP CONSTRAINT "supervisor_event_messages_role_id_supervisor_roles_id_fk";
ALTER TABLE "background_supervisor_event_pending" DROP CONSTRAINT "supervisor_event_pending_role_id_supervisor_roles_id_fk";
ALTER TABLE "background_supervisor_event_routes" DROP CONSTRAINT "supervisor_event_routes_role_id_supervisor_roles_id_fk";
ALTER TABLE "background_supervisor_event_settings" DROP CONSTRAINT "supervisor_event_settings_role_id_supervisor_roles_id_fk";
ALTER TABLE "background_supervisors" DROP CONSTRAINT "supervisor_roles_section_conversation_sections_id_fk";
ALTER TABLE "background_supervisors" DROP CONSTRAINT "supervisor_roles_parent_role_id_supervisor_roles_id_fk";
ALTER TABLE "tasks_ext_supervisor" DROP CONSTRAINT "tasks_ext_supervisor_supervisor_supervisor_roles_id_fk";
DROP INDEX "supervisor_event_messages_role_idx";
DROP INDEX "supervisor_event_pending_key_idx";
DROP INDEX "supervisor_event_routes_role_idx";
DROP INDEX "supervisor_roles_name_idx";
CREATE INDEX "background_supervisor_event_messages_role_idx" ON "background_supervisor_event_messages" USING btree ("role_id","sent_at");
CREATE INDEX "background_supervisor_event_routes_role_idx" ON "background_supervisor_event_routes" USING btree ("role_id");
-- singularity:phase contract
ALTER TABLE "background_supervisor_event_messages" ADD CONSTRAINT "background_supervisor_event_messages_role_id_background_supervisors_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."background_supervisors"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "background_supervisor_event_pending" ADD CONSTRAINT "background_supervisor_event_pending_role_id_background_supervisors_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."background_supervisors"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "background_supervisor_event_routes" ADD CONSTRAINT "background_supervisor_event_routes_role_id_background_supervisors_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."background_supervisors"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "background_supervisor_event_settings" ADD CONSTRAINT "background_supervisor_event_settings_role_id_background_supervisors_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."background_supervisors"("id") ON DELETE cascade ON UPDATE cascade;
ALTER TABLE "background_supervisors" ADD CONSTRAINT "background_supervisors_section_conversation_sections_id_fk" FOREIGN KEY ("section") REFERENCES "public"."conversation_sections"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "tasks_ext_supervisor" ADD CONSTRAINT "tasks_ext_supervisor_supervisor_background_supervisors_id_fk" FOREIGN KEY ("supervisor") REFERENCES "public"."background_supervisors"("id") ON DELETE restrict ON UPDATE cascade;
CREATE UNIQUE INDEX "background_supervisor_event_pending_key_idx" ON "background_supervisor_event_pending" USING btree ("role_id","stream_id","key");
CREATE UNIQUE INDEX "background_supervisors_name_idx" ON "background_supervisors" USING btree (lower("name"));
ALTER TABLE "background_supervisors" DROP COLUMN "parent_role_id";
-- singularity:claims
