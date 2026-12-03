-- Operational writes now target the ERD. Keep the legacy tables in sync for
-- application extensions that still reference their identifiers.
DROP TRIGGER sync_legacy_flight ON flights;
CREATE TRIGGER sync_legacy_flight AFTER INSERT OR UPDATE ON flights
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION sync_legacy_flight_to_erd();
DROP TRIGGER sync_legacy_milestone ON milestones;
CREATE TRIGGER sync_legacy_milestone AFTER INSERT OR UPDATE ON milestones
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION sync_legacy_milestone_to_erd();

CREATE FUNCTION set_erd_turnaround_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.turnaround_status := CASE WHEN NEW.actual_off_block_time IS NOT NULL THEN 'completed'
    WHEN NEW.actual_on_block_time IS NOT NULL THEN 'in_progress' ELSE 'planned' END;
  RETURN NEW;
END $$;
CREATE TRIGGER set_erd_turnaround_status BEFORE UPDATE OF actual_on_block_time, actual_off_block_time ON turnaround
  FOR EACH ROW EXECUTE FUNCTION set_erd_turnaround_status();

CREATE FUNCTION sync_erd_turnaround_to_legacy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE base_time TIMESTAMPTZ;
BEGIN
  IF NEW.legacy_flight_id IS NULL THEN RETURN NEW; END IF;
  UPDATE flights SET
    stand=COALESCE(NEW.stand_no, stand),
    eta=COALESCE(round(extract(epoch FROM NEW.estimated_arrival_time)*1000)::bigint, eta),
    on_block=round(extract(epoch FROM NEW.actual_on_block_time)*1000)::bigint,
    off_block=round(extract(epoch FROM NEW.actual_off_block_time)*1000)::bigint,
    tobt=round(extract(epoch FROM NEW.current_tobt)*1000)::bigint,
    tobt_sent_at=round(extract(epoch FROM NEW.tobt_sent_at)*1000)::bigint,
    tsat=round(extract(epoch FROM NEW.current_tsat)*1000)::bigint
    WHERE id=NEW.legacy_flight_id;
  IF OLD.actual_on_block_time IS DISTINCT FROM NEW.actual_on_block_time OR OLD.estimated_arrival_time IS DISTINCT FROM NEW.estimated_arrival_time THEN
    base_time := COALESCE(NEW.actual_on_block_time, NEW.estimated_arrival_time);
    UPDATE ground_task g SET planned_start_time=base_time + x.start_minutes*interval '1 minute',
      planned_end_time=base_time + x.end_minutes*interval '1 minute'
      FROM turnaround_task_template x WHERE g.turnaround_id=NEW.turnaround_id AND g.task_type=x.task_type;
  END IF;
  IF NEW.departure_flight_id IS NOT NULL AND (OLD.actual_on_block_time IS DISTINCT FROM NEW.actual_on_block_time OR OLD.actual_off_block_time IS DISTINCT FROM NEW.actual_off_block_time) THEN
    UPDATE flight SET flight_status=CASE WHEN NEW.actual_off_block_time IS NOT NULL THEN 'off_block'
      WHEN NEW.actual_on_block_time IS NOT NULL THEN 'on_stand' ELSE 'scheduled' END WHERE flight_id=NEW.departure_flight_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_erd_turnaround AFTER UPDATE OF stand_no, estimated_arrival_time, actual_on_block_time, actual_off_block_time, current_tobt, tobt_sent_at, current_tsat ON turnaround
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION sync_erd_turnaround_to_legacy();

CREATE FUNCTION set_erd_ground_task_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.task_status := CASE WHEN NEW.actual_end_time IS NOT NULL THEN 'completed'
    WHEN NEW.actual_start_time IS NOT NULL THEN 'in_progress' ELSE 'planned' END;
  RETURN NEW;
END $$;
CREATE TRIGGER set_erd_ground_task_status BEFORE UPDATE OF actual_start_time, actual_end_time ON ground_task
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION set_erd_ground_task_status();

CREATE FUNCTION sync_erd_task_to_legacy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE f_id INT;
BEGIN
  IF OLD.actual_start_time IS NOT DISTINCT FROM NEW.actual_start_time AND OLD.actual_end_time IS NOT DISTINCT FROM NEW.actual_end_time THEN RETURN NEW; END IF;
  SELECT legacy_flight_id INTO f_id FROM turnaround WHERE turnaround_id=NEW.turnaround_id;
  IF f_id IS NOT NULL THEN
    INSERT INTO milestones (flight_id,task,started_at,finished_at)
      VALUES (f_id,NEW.task_type,round(extract(epoch FROM NEW.actual_start_time)*1000)::bigint,round(extract(epoch FROM NEW.actual_end_time)*1000)::bigint)
      ON CONFLICT (flight_id,task) DO UPDATE SET started_at=EXCLUDED.started_at, finished_at=EXCLUDED.finished_at;
  END IF;
  IF NEW.actual_start_time IS NOT NULL AND OLD.actual_start_time IS DISTINCT FROM NEW.actual_start_time THEN
    INSERT INTO task_event(task_id,event_type,event_time,recorded_at) VALUES (NEW.task_id,'start',NEW.actual_start_time,clock_timestamp()) ON CONFLICT DO NOTHING;
  END IF;
  IF NEW.actual_end_time IS NOT NULL AND OLD.actual_end_time IS DISTINCT FROM NEW.actual_end_time THEN
    INSERT INTO task_event(task_id,event_type,event_time,recorded_at) VALUES (NEW.task_id,'finish',NEW.actual_end_time,clock_timestamp()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_erd_task AFTER UPDATE OF actual_start_time, actual_end_time ON ground_task
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION sync_erd_task_to_legacy();
