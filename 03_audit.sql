-- Tamper-evident, append-only audit log. Hash is computed INSIDE the database so the app cannot forge or skip the chain.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION audit_append(
  p_actor text, p_action text, p_entity_type text, p_entity_id text,
  p_country text, p_restaurant text, p_ip text, p_ua text, p_before jsonb, p_after jsonb
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE prev text; h text; new_id bigint; ts timestamp := date_trunc('milliseconds', clock_timestamp() at time zone 'UTC'); -- naive UTC, ms precision = exactly what the column stores
BEGIN
  PERFORM pg_advisory_xact_lock(727001);               -- serialise appends -> strictly linear chain
  SELECT "hash" INTO prev FROM "AuditLog" ORDER BY "id" DESC LIMIT 1;
  h := encode(digest(concat_ws('|', COALESCE(prev,''), COALESCE(p_actor,''), p_action, p_entity_type,
        COALESCE(p_entity_id,''), COALESCE(p_country,''), COALESCE(p_restaurant,''),
        COALESCE(p_before::text,''), COALESCE(p_after::text,''), to_char(ts,'YYYY-MM-DD"T"HH24:MI:SS.MS')), 'sha256'), 'hex');
  INSERT INTO "AuditLog"("actorId","action","entityType","entityId","countryId","restaurantId","ip","userAgent","before","after","prevHash","hash","createdAt")
  VALUES (p_actor,p_action,p_entity_type,p_entity_id,p_country,p_restaurant,p_ip,p_ua,p_before,p_after,prev,h,ts)
  RETURNING "id" INTO new_id;
  RETURN new_id;
END $$;

-- Integrity check: returns the id of the first broken link, or NULL when the whole chain is intact.
CREATE OR REPLACE FUNCTION audit_verify_chain() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; prev text := NULL; expect text;
BEGIN
  FOR r IN SELECT * FROM "AuditLog" ORDER BY "id" LOOP
    IF r."prevHash" IS DISTINCT FROM prev THEN RETURN r."id"; END IF;
    expect := encode(digest(concat_ws('|', COALESCE(prev,''), COALESCE(r."actorId",''), r."action", r."entityType",
        COALESCE(r."entityId",''), COALESCE(r."countryId",''), COALESCE(r."restaurantId",''),
        COALESCE(r."before"::text,''), COALESCE(r."after"::text,''), to_char(r."createdAt",'YYYY-MM-DD"T"HH24:MI:SS.MS')), 'sha256'), 'hex');
    IF expect <> r."hash" THEN RETURN r."id"; END IF;
    prev := r."hash";
  END LOOP;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION audit_append(text,text,text,text,text,text,text,text,jsonb,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION audit_verify_chain() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_append(text,text,text,text,text,text,text,text,jsonb,jsonb) TO academy_app;
GRANT EXECUTE ON FUNCTION audit_verify_chain() TO academy_app;
