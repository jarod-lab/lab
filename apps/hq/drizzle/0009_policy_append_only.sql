-- The history rule, at the database: a saved policy, an audit row, a readiness result, an
-- attestation and a setup request are never updated or deleted, whoever asks. Only an insert
-- changes what the history says. (TRUNCATE is left to the database owner.) A probe request is
-- the one exception: only `fulfilled_at` may be set, and it is never deleted.
CREATE FUNCTION "hq"."autonomy_policies_append_only"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.autonomy_policies is append-only: a policy version is never updated or deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "autonomy_policies_append_only"
	BEFORE UPDATE OR DELETE ON "hq"."autonomy_policies"
	FOR EACH ROW EXECUTE FUNCTION "hq"."autonomy_policies_append_only"();
--> statement-breakpoint
CREATE FUNCTION "hq"."policy_audit_append_only"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.policy_audit is append-only: an audit row is never updated or deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "policy_audit_append_only"
	BEFORE UPDATE OR DELETE ON "hq"."policy_audit"
	FOR EACH ROW EXECUTE FUNCTION "hq"."policy_audit_append_only"();
--> statement-breakpoint
CREATE FUNCTION "hq"."readiness_results_append_only"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.readiness_results is append-only: a result is never updated or deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "readiness_results_append_only"
	BEFORE UPDATE OR DELETE ON "hq"."readiness_results"
	FOR EACH ROW EXECUTE FUNCTION "hq"."readiness_results_append_only"();
--> statement-breakpoint
CREATE FUNCTION "hq"."readiness_attestations_append_only"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.readiness_attestations is append-only: an attestation is never updated or deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "readiness_attestations_append_only"
	BEFORE UPDATE OR DELETE ON "hq"."readiness_attestations"
	FOR EACH ROW EXECUTE FUNCTION "hq"."readiness_attestations_append_only"();
--> statement-breakpoint
CREATE FUNCTION "hq"."readiness_setups_append_only"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.readiness_setups is append-only: a setup is never updated or deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "readiness_setups_append_only"
	BEFORE UPDATE OR DELETE ON "hq"."readiness_setups"
	FOR EACH ROW EXECUTE FUNCTION "hq"."readiness_setups_append_only"();
--> statement-breakpoint
CREATE FUNCTION "hq"."readiness_probe_requests_frozen"() RETURNS trigger AS $$
BEGIN
	RAISE EXCEPTION 'hq.readiness_probe_requests: only fulfilled_at is ever changed, and a request is never deleted'
		USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "readiness_probe_requests_frozen"
	BEFORE UPDATE OF "id", "repo", "requested_by", "requested_at" OR DELETE ON "hq"."readiness_probe_requests"
	FOR EACH ROW EXECUTE FUNCTION "hq"."readiness_probe_requests_frozen"();
