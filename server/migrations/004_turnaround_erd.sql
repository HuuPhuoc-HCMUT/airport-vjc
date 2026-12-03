-- Add the supplied operational ERD alongside the existing application tables.
-- Existing rows describe one departure and its turnaround; the arrival leg is unknown.
-- Legacy identifiers make the backfill traceable and allow the current app to migrate gradually.
CREATE TABLE aircraft (
  aircraft_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  registration_no VARCHAR(20) NOT NULL UNIQUE,
  aircraft_type VARCHAR(50) NOT NULL
);
CREATE TABLE flight (
  flight_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aircraft_id INT REFERENCES aircraft(aircraft_id),
  flight_no VARCHAR(20) NOT NULL,
  origin_airport VARCHAR(10) NOT NULL,
  destination_airport VARCHAR(10) NOT NULL,
  scheduled_departure TIMESTAMPTZ,
  scheduled_arrival TIMESTAMPTZ,
  actual_departure TIMESTAMPTZ,
  actual_arrival TIMESTAMPTZ,
  flight_status VARCHAR(30),
  legacy_flight_id INT UNIQUE REFERENCES flights(id) ON DELETE CASCADE
);
CREATE TABLE turnaround (
  turnaround_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aircraft_id INT NOT NULL REFERENCES aircraft(aircraft_id),
  arrival_flight_id INT UNIQUE REFERENCES flight(flight_id),
  departure_flight_id INT UNIQUE REFERENCES flight(flight_id),
  airport_code VARCHAR(10) NOT NULL,
  stand_no VARCHAR(20),
  planned_start_time TIMESTAMPTZ,
  planned_end_time TIMESTAMPTZ,
  actual_on_block_time TIMESTAMPTZ,
  actual_off_block_time TIMESTAMPTZ,
  turnaround_status VARCHAR(30) NOT NULL,
  -- The existing application also needs ETA, TOBT and TSAT for its A-CDM engine.
  estimated_arrival_time TIMESTAMPTZ,
  current_tobt TIMESTAMPTZ,
  tobt_sent_at TIMESTAMPTZ,
  current_tsat TIMESTAMPTZ,
  legacy_flight_id INT UNIQUE REFERENCES flights(id) ON DELETE CASCADE
);
CREATE TABLE ground_team (
  team_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_name VARCHAR(100) NOT NULL UNIQUE,
  team_type VARCHAR(50) NOT NULL
);
CREATE TABLE staff (
  staff_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id INT REFERENCES ground_team(team_id),
  full_name VARCHAR(100) NOT NULL,
  staff_role VARCHAR(50) NOT NULL
);
CREATE TABLE ground_task (
  task_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  turnaround_id INT NOT NULL REFERENCES turnaround(turnaround_id) ON DELETE CASCADE,
  team_id INT REFERENCES ground_team(team_id),
  task_type VARCHAR(50) NOT NULL,
  task_status VARCHAR(30) NOT NULL,
  planned_start_time TIMESTAMPTZ,
  planned_end_time TIMESTAMPTZ,
  actual_start_time TIMESTAMPTZ,
  actual_end_time TIMESTAMPTZ,
  UNIQUE (turnaround_id, task_type)
);
CREATE TABLE task_event (
  event_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id INT NOT NULL REFERENCES ground_task(task_id) ON DELETE CASCADE,
  recorded_by INT REFERENCES staff(staff_id),
  event_type VARCHAR(50) NOT NULL,
  event_time TIMESTAMPTZ NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  event_note TEXT,
  UNIQUE (task_id, event_type, event_time)
);
CREATE TABLE ground_service (
  service_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id INT NOT NULL REFERENCES ground_task(task_id) ON DELETE CASCADE,
  service_type VARCHAR(50) NOT NULL,
  quantity DECIMAL(10,2), quantity_unit VARCHAR(20), completion_status VARCHAR(30)
);
CREATE TABLE tobt_update (
  update_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  turnaround_id INT NOT NULL REFERENCES turnaround(turnaround_id) ON DELETE CASCADE,
  confirmed_by INT REFERENCES staff(staff_id),
  proposed_tobt TIMESTAMPTZ NOT NULL,
  confirmed_tobt TIMESTAMPTZ,
  update_status VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  confirmed_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  legacy_acdm_log_id INT UNIQUE REFERENCES acdm_log(id) ON DELETE CASCADE
);
CREATE TABLE crew_member (crew_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, full_name VARCHAR(100) NOT NULL, crew_role VARCHAR(50) NOT NULL);
CREATE TABLE crew_assignment (
  crew_id INT NOT NULL REFERENCES crew_member(crew_id), flight_id INT NOT NULL REFERENCES flight(flight_id) ON DELETE CASCADE,
  assignment_role VARCHAR(50) NOT NULL, PRIMARY KEY (crew_id, flight_id)
);
CREATE TABLE passenger (passenger_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, full_name VARCHAR(100) NOT NULL, contact_info VARCHAR(100));
CREATE TABLE flight_passenger (
  flight_id INT NOT NULL REFERENCES flight(flight_id) ON DELETE CASCADE, passenger_id INT NOT NULL REFERENCES passenger(passenger_id),
  seat_no VARCHAR(10), boarding_status VARCHAR(30), PRIMARY KEY (flight_id, passenger_id)
);
CREATE TABLE baggage (
  baggage_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, flight_id INT NOT NULL, passenger_id INT NOT NULL,
  tag_no VARCHAR(30) NOT NULL UNIQUE, weight DECIMAL(6,2), handling_status VARCHAR(30),
  FOREIGN KEY (flight_id, passenger_id) REFERENCES flight_passenger(flight_id, passenger_id) ON DELETE CASCADE
);
CREATE TABLE meal (meal_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, meal_name VARCHAR(100) NOT NULL, meal_category VARCHAR(50), description VARCHAR(200));
CREATE TABLE flight_meal (
  flight_id INT NOT NULL REFERENCES flight(flight_id) ON DELETE CASCADE, meal_id INT NOT NULL REFERENCES meal(meal_id),
  quantity_loaded INT, loading_status VARCHAR(30), PRIMARY KEY (flight_id, meal_id)
);

-- Stable task definitions mirror the application's current turnaround plan.
CREATE TABLE turnaround_task_template (
  task_type VARCHAR(50) PRIMARY KEY, team_name VARCHAR(100) NOT NULL REFERENCES ground_team(team_name),
  start_minutes INT NOT NULL, end_minutes INT NOT NULL
);
INSERT INTO ground_team (team_name, team_type) VALUES
  ('Ramp','Ramp'), ('Gate','Gate'), ('Baggage','Baggage'), ('Fuel','Fuel'),
  ('Servicing','Servicing'), ('Catering','Catering'), ('Cleaning','Cleaning');
INSERT INTO turnaround_task_template VALUES
  ('chocks_gpu','Ramp',1,3), ('deboarding','Gate',2,10), ('bag_unload','Baggage',3,12),
  ('refuel','Fuel',5,20), ('water_waste','Servicing',8,15), ('catering','Catering',9,17),
  ('cleaning','Cleaning',10,18), ('bag_load','Baggage',12,20), ('boarding','Gate',15,25),
  ('final_checks','Ramp',25,28), ('pushback_prep','Ramp',28,30);

-- One-way compatibility bridge: existing app writes are mirrored into the ERD tables.
-- It does not infer the unknown inbound flight, passenger identities or event recorder.
CREATE FUNCTION sync_legacy_flight_to_erd() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a_id INT; leg_id INT; turn_id INT; base_time TIMESTAMPTZ;
BEGIN
  INSERT INTO aircraft (registration_no, aircraft_type) VALUES (NEW.reg, NEW.ac_type)
    ON CONFLICT (registration_no) DO UPDATE SET aircraft_type=EXCLUDED.aircraft_type
    RETURNING aircraft_id INTO a_id;
  INSERT INTO flight (aircraft_id, flight_no, origin_airport, destination_airport, scheduled_departure, flight_status, legacy_flight_id)
    VALUES (a_id, NEW.flight_no, split_part(NEW.route,'-',1), split_part(NEW.route,'-',2), to_timestamp(NEW.std / 1000.0),
      CASE WHEN NEW.off_block IS NOT NULL THEN 'off_block' WHEN NEW.on_block IS NOT NULL THEN 'on_stand' ELSE 'scheduled' END, NEW.id)
    ON CONFLICT (legacy_flight_id) DO UPDATE SET aircraft_id=EXCLUDED.aircraft_id, flight_no=EXCLUDED.flight_no,
      origin_airport=EXCLUDED.origin_airport, destination_airport=EXCLUDED.destination_airport,
      scheduled_departure=EXCLUDED.scheduled_departure, flight_status=EXCLUDED.flight_status
    RETURNING flight_id INTO leg_id;
  INSERT INTO turnaround (aircraft_id, departure_flight_id, airport_code, stand_no, planned_start_time, planned_end_time,
    actual_on_block_time, actual_off_block_time, turnaround_status, estimated_arrival_time, current_tobt, tobt_sent_at, current_tsat, legacy_flight_id)
    VALUES (a_id, leg_id, split_part(NEW.route,'-',1), NEW.stand, to_timestamp(NEW.sta / 1000.0), to_timestamp(NEW.std / 1000.0),
      to_timestamp(NEW.on_block / 1000.0), to_timestamp(NEW.off_block / 1000.0),
      CASE WHEN NEW.off_block IS NOT NULL THEN 'completed' WHEN NEW.on_block IS NOT NULL THEN 'in_progress' ELSE 'planned' END,
      to_timestamp(NEW.eta / 1000.0), to_timestamp(NEW.tobt / 1000.0), to_timestamp(NEW.tobt_sent_at / 1000.0), to_timestamp(NEW.tsat / 1000.0), NEW.id)
    ON CONFLICT (legacy_flight_id) DO UPDATE SET aircraft_id=EXCLUDED.aircraft_id, departure_flight_id=EXCLUDED.departure_flight_id,
      airport_code=EXCLUDED.airport_code, stand_no=EXCLUDED.stand_no, planned_start_time=EXCLUDED.planned_start_time,
      planned_end_time=EXCLUDED.planned_end_time, actual_on_block_time=EXCLUDED.actual_on_block_time, actual_off_block_time=EXCLUDED.actual_off_block_time,
      turnaround_status=EXCLUDED.turnaround_status, estimated_arrival_time=EXCLUDED.estimated_arrival_time,
      current_tobt=EXCLUDED.current_tobt, tobt_sent_at=EXCLUDED.tobt_sent_at, current_tsat=EXCLUDED.current_tsat
    RETURNING turnaround_id INTO turn_id;
  base_time := to_timestamp(COALESCE(NEW.on_block, NEW.eta) / 1000.0);
  INSERT INTO ground_task (turnaround_id, team_id, task_type, task_status, planned_start_time, planned_end_time)
    SELECT turn_id, g.team_id, t.task_type, 'planned', base_time + t.start_minutes * interval '1 minute', base_time + t.end_minutes * interval '1 minute'
    FROM turnaround_task_template t JOIN ground_team g ON g.team_name=t.team_name
    ON CONFLICT (turnaround_id, task_type) DO UPDATE SET team_id=EXCLUDED.team_id,
      planned_start_time=EXCLUDED.planned_start_time, planned_end_time=EXCLUDED.planned_end_time;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_legacy_flight AFTER INSERT OR UPDATE ON flights FOR EACH ROW EXECUTE FUNCTION sync_legacy_flight_to_erd();

CREATE FUNCTION sync_legacy_milestone_to_erd() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE task_key INT;
BEGIN
  SELECT g.task_id INTO task_key FROM ground_task g JOIN turnaround t ON t.turnaround_id=g.turnaround_id
    WHERE t.legacy_flight_id=NEW.flight_id AND g.task_type=NEW.task;
  IF task_key IS NULL THEN RAISE EXCEPTION 'No ERD ground task for flight % task %', NEW.flight_id, NEW.task; END IF;
  UPDATE ground_task SET actual_start_time=to_timestamp(NEW.started_at / 1000.0), actual_end_time=to_timestamp(NEW.finished_at / 1000.0),
    task_status=CASE WHEN NEW.finished_at IS NOT NULL THEN 'completed' WHEN NEW.started_at IS NOT NULL THEN 'in_progress' ELSE 'planned' END
    WHERE task_id=task_key;
  IF NEW.started_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.started_at IS DISTINCT FROM NEW.started_at) THEN
    INSERT INTO task_event (task_id,event_type,event_time,recorded_at) VALUES (task_key,'start',to_timestamp(NEW.started_at / 1000.0),clock_timestamp()) ON CONFLICT DO NOTHING;
  END IF;
  IF NEW.finished_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.finished_at IS DISTINCT FROM NEW.finished_at) THEN
    INSERT INTO task_event (task_id,event_type,event_time,recorded_at) VALUES (task_key,'finish',to_timestamp(NEW.finished_at / 1000.0),clock_timestamp()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_legacy_milestone AFTER INSERT OR UPDATE ON milestones FOR EACH ROW EXECUTE FUNCTION sync_legacy_milestone_to_erd();

CREATE FUNCTION sync_legacy_acdm_to_erd() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO tobt_update (turnaround_id,proposed_tobt,confirmed_tobt,update_status,created_at,confirmed_at,sent_at,legacy_acdm_log_id)
    SELECT t.turnaround_id,to_timestamp(NEW.tobt / 1000.0),CASE WHEN NEW.source='confirmed' THEN to_timestamp(NEW.tobt / 1000.0) END,
      'sent',to_timestamp(NEW.at / 1000.0),CASE WHEN NEW.source='confirmed' THEN to_timestamp(NEW.at / 1000.0) END,to_timestamp(NEW.at / 1000.0),NEW.id
    FROM turnaround t WHERE t.legacy_flight_id=NEW.flight_id
    ON CONFLICT (legacy_acdm_log_id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER sync_legacy_acdm AFTER INSERT ON acdm_log FOR EACH ROW EXECUTE FUNCTION sync_legacy_acdm_to_erd();

-- Backfill through the same bridges. These UPDATEs do not alter legacy data.
UPDATE flights SET eta=eta;
UPDATE milestones SET flight_id=flight_id;
INSERT INTO task_event (task_id,event_type,event_time,recorded_at,event_note)
  SELECT g.task_id, e.event_type, to_timestamp(e.event_time / 1000.0), clock_timestamp(),
    'Imported from legacy milestone; original receipt time and recorder are unavailable'
  FROM milestones m JOIN turnaround t ON t.legacy_flight_id=m.flight_id
    JOIN ground_task g ON g.turnaround_id=t.turnaround_id AND g.task_type=m.task
    CROSS JOIN LATERAL (VALUES ('start',m.started_at), ('finish',m.finished_at)) AS e(event_type,event_time)
  WHERE e.event_time IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO tobt_update (turnaround_id,proposed_tobt,confirmed_tobt,update_status,created_at,confirmed_at,sent_at,legacy_acdm_log_id)
  SELECT t.turnaround_id,to_timestamp(l.tobt / 1000.0),CASE WHEN l.source='confirmed' THEN to_timestamp(l.tobt / 1000.0) END,
    'sent',to_timestamp(l.at / 1000.0),CASE WHEN l.source='confirmed' THEN to_timestamp(l.at / 1000.0) END,to_timestamp(l.at / 1000.0),l.id
  FROM acdm_log l JOIN turnaround t ON t.legacy_flight_id=l.flight_id ON CONFLICT (legacy_acdm_log_id) DO NOTHING;

-- Match the existing Supabase security posture: only the table owner can access via the SQL connection.
ALTER TABLE aircraft ENABLE ROW LEVEL SECURITY;
ALTER TABLE flight ENABLE ROW LEVEL SECURITY;
ALTER TABLE turnaround ENABLE ROW LEVEL SECURITY;
ALTER TABLE ground_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE ground_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE ground_service ENABLE ROW LEVEL SECURITY;
ALTER TABLE tobt_update ENABLE ROW LEVEL SECURITY;
ALTER TABLE crew_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE crew_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE passenger ENABLE ROW LEVEL SECURITY;
ALTER TABLE flight_passenger ENABLE ROW LEVEL SECURITY;
ALTER TABLE baggage ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal ENABLE ROW LEVEL SECURITY;
ALTER TABLE flight_meal ENABLE ROW LEVEL SECURITY;
ALTER TABLE turnaround_task_template ENABLE ROW LEVEL SECURITY;
