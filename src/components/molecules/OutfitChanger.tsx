import { registerJob } from "src/features/life/scheduler";
import { useEffect } from "react";
import { useAppDispatch } from "src/store/hooks";
import { outfitCheck } from "src/features/character/engine/outfitJob";

const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 15 * 1000;

// Changing clothes (2026-12-30): characters with a wardrobe put on something
// else every few days. The job itself is in
// features/character/engine/outfitJob.ts; this puts it on the scheduler
// (#209), which also runs it for catch-up and Simulate a day.
const OutfitChanger = () => {
  const dispatch = useAppDispatch();
  useEffect(() => registerJob("outfit", { everyMs: CHECK_EVERY_MS, firstMs: FIRST_CHECK_MS }, (at) => dispatch(outfitCheck(at))), [dispatch]);
  return null;
};

export default OutfitChanger;
