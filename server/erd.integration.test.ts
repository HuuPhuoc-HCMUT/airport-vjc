import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";

// This test creates and drops only its own temporary database. Run with `pnpm test:db`.
test("ERD migration preserves legacy data and mirrors operational writes", async () => {
  const name = `turnsync_erd_test_${process.pid}_${Math.floor(Math.random() * 1_000_000)}`;
  const common = {
    host: process.env.TURNSYNC_DB_HOST || "localhost",
    port: Number(process.env.TURNSYNC_DB_PORT || 5432),
    user: process.env.TURNSYNC_DB_USER || "postgres",
    password: process.env.TURNSYNC_DB_PASSWORD || "TurnSync_Dev1!",
  };
  const admin = new pg.Client({ ...common, database: "postgres" });
  let db: pg.Client | undefined;
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    db = new pg.Client({ ...common, database: name });
    await db.connect();
    await db.query("CREATE TABLE _migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    for (const migration of ["001_initial.sql", "002_sessions.sql", "003_rls.sql"]) {
      await db.query(await readFile(new URL(`./migrations/${migration}`, import.meta.url), "utf8"));
    }
    const legacy = await db.query(`INSERT INTO flights (flight_no,route,reg,ac_type,stand,sta,std,eta,on_block)
      VALUES ('VJTEST','SGN-HAN','VN-TEST','A321','12',1800000000000,1800002100000,1800000060000,1800000120000) RETURNING id`);
    const id = legacy.rows[0].id;
    await db.query("INSERT INTO milestones (flight_id,task,started_at,finished_at) VALUES ($1,'refuel',1800000300000,1800001200000)", [id]);
    await db.query(`INSERT INTO acdm_log (flight_id,tobt,tsat,slot_lost,source,"at")
      VALUES ($1,1800002100000,1800002400000,false,'confirmed',1800000000000)`, [id]);
    await db.query(await readFile(new URL("./migrations/004_turnaround_erd.sql", import.meta.url), "utf8"));

    const migrated = await db.query(`SELECT t.turnaround_id,t.arrival_flight_id,t.stand_no,a.registration_no,l.flight_no,
      (extract(epoch FROM t.planned_start_time)*1000)::bigint AS sta
      FROM turnaround t JOIN flight l ON l.flight_id=t.departure_flight_id
      JOIN aircraft a ON a.aircraft_id=t.aircraft_id WHERE t.legacy_flight_id=$1`, [id]);
    assert.equal(migrated.rowCount, 1);
    assert.deepEqual([migrated.rows[0].arrival_flight_id, migrated.rows[0].stand_no, migrated.rows[0].registration_no, migrated.rows[0].flight_no, Number(migrated.rows[0].sta)],
      [null, "12", "VN-TEST", "VJTEST", 1800000000000]);
    const turnId = migrated.rows[0].turnaround_id;
    const counts = await db.query(`SELECT (SELECT count(*)::int FROM ground_task WHERE turnaround_id=$1) AS tasks,
      (SELECT count(*)::int FROM task_event e JOIN ground_task g ON g.task_id=e.task_id WHERE g.turnaround_id=$1) AS events,
      (SELECT count(*)::int FROM tobt_update WHERE turnaround_id=$1) AS updates`, [turnId]);
    assert.deepEqual(counts.rows[0], { tasks: 11, events: 2, updates: 1 });
    await db.query("UPDATE flights SET stand='15' WHERE id=$1", [id]);
    assert.equal((await db.query("SELECT stand_no FROM turnaround WHERE turnaround_id=$1", [turnId])).rows[0].stand_no, "15");
    await db.query("INSERT INTO milestones (flight_id,task,started_at) VALUES ($1,'boarding',1800001000000)", [id]);
    await db.query("UPDATE milestones SET finished_at=1800001600000 WHERE flight_id=$1 AND task='boarding'", [id]);
    const task = await db.query(`SELECT g.task_status, count(e.event_id)::int AS events FROM ground_task g
      LEFT JOIN task_event e ON e.task_id=g.task_id WHERE g.turnaround_id=$1 AND g.task_type='boarding' GROUP BY g.task_id`, [turnId]);
    assert.deepEqual(task.rows[0], { task_status: "completed", events: 2 });
    await db.query(await readFile(new URL("./migrations/005_erd_write_bridge.sql", import.meta.url), "utf8"));
    await db.query("UPDATE turnaround SET stand_no='18', actual_on_block_time=to_timestamp(1800000180) WHERE turnaround_id=$1", [turnId]);
    const oldFlight = await db.query("SELECT stand,on_block FROM flights WHERE id=$1", [id]);
    assert.deepEqual([oldFlight.rows[0].stand, Number(oldFlight.rows[0].on_block)], ["18", 1800000180000]);
    await db.query("UPDATE ground_task SET actual_start_time=to_timestamp(1800000540), actual_end_time=to_timestamp(1800001020) WHERE turnaround_id=$1 AND task_type='catering'", [turnId]);
    const oldMilestone = await db.query("SELECT started_at,finished_at FROM milestones WHERE flight_id=$1 AND task='catering'", [id]);
    assert.deepEqual([Number(oldMilestone.rows[0].started_at), Number(oldMilestone.rows[0].finished_at)], [1800000540000, 1800001020000]);
    const erdTask = await db.query(`SELECT g.task_status,count(e.event_id)::int AS events FROM ground_task g
      LEFT JOIN task_event e ON e.task_id=g.task_id WHERE g.turnaround_id=$1 AND g.task_type='catering' GROUP BY g.task_id`, [turnId]);
    assert.deepEqual(erdTask.rows[0], { task_status: "completed", events: 2 });
    await db.query("DELETE FROM flights WHERE id=$1", [id]);
    assert.equal((await db.query("SELECT 1 FROM turnaround WHERE turnaround_id=$1", [turnId])).rowCount, 0);
  } finally {
    await db?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.end();
  }
});
