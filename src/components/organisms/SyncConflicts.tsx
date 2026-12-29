import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "src/components/atoms/button";
import { useAppDispatch } from "src/store/hooks";
import { fetchChats } from "src/features/chatSlice";
import { settleSyncConflict, SyncConflict, syncConflicts } from "src/features/sync/syncLocal";
import { formatRelativeTime } from "src/utils/formatRelativeTime";

// Chats sync couldn't merge (#292): an old chat whose messages have no ids,
// changed on two computers, keeps the other computer's version as "(other
// version)". Each is listed here, to keep one and remove the other.
const SyncConflicts: React.FC = () => {
  const dispatch = useAppDispatch();
  const [list, setList] = useState<SyncConflict[]>([]);
  const load = useCallback(() => void syncConflicts().then(setList).catch(() => setList([])), []);
  useEffect(load, [load]);

  if (list.length === 0) return null;
  const settle = async (c: SyncConflict, keep: "copy" | "original") => {
    await settleSyncConflict(c, keep);
    await dispatch(fetchChats());
    load();
  };
  return (
    <section aria-label="Versions to settle" className="flex flex-col gap-2 rounded-xl bg-warning/10 p-3 ring-1 ring-inset ring-warning/30">
      <div className="text-sm font-semibold text-foreground">Versions to settle</div>
      <p className="text-xs text-muted-foreground">These chats changed on two computers and couldn't be merged, so both versions are kept. Keep one.</p>
      <ul className="flex flex-col gap-2">
        {list.map((c) => (
          <li key={c.copyId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              <Link to={`/chat/${c.originalId}`} className="font-medium text-foreground underline-offset-2 hover:underline">{c.title}</Link>
              {" and "}
              <Link to={`/chat/${c.copyId}`} className="text-muted-foreground underline-offset-2 hover:underline">its other version</Link>
              <span className="text-xs text-subtle"> · {formatRelativeTime(c.at)}</span>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => void settle(c, "original")}>Keep this one</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void settle(c, "copy")}>Keep the other version</Button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default SyncConflicts;
