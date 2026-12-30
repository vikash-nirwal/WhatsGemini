import { registerJob } from "src/features/life/scheduler";
import { useEffect } from "react";
import { useAppDispatch } from "src/store/hooks";
import { habitsCheck } from "src/features/character/engine/habitsJob";

const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 50 * 1000;

// Small habits (2026-12-30), once a week per character with the switch on.
// The job is in features/character/engine/habitsJob.ts; this puts it on the
// scheduler (#209).
const HabitsWriter = () => {
  const dispatch = useAppDispatch();
  useEffect(() => registerJob("habits", { everyMs: CHECK_EVERY_MS, firstMs: FIRST_CHECK_MS }, () => dispatch(habitsCheck())), [dispatch]);
  return null;
};

export default HabitsWriter;
