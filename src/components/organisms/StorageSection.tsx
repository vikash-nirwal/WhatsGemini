import React, { useCallback, useEffect, useState } from "react";
import { FaBroom, FaHdd } from "react-icons/fa";
import { toast } from "sonner";
import { Button } from "src/components/atoms/button";
import { useModal } from "src/contexts/ModalContext";
import { clearUnusedMedia, formatBytes, measureMedia, MediaUsage } from "src/features/media/mediaCleanup";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// "Storage", in Settings > Data (2026-12-17): what the pictures take and a
// way to clear the ones nothing shows any more.
const StorageSection: React.FC = () => {
  const { showConfirm } = useModal();
  const [usage, setUsage] = useState<MediaUsage | null>(null);
  const [busy, setBusy] = useState(false);

  const measure = useCallback(async () => {
    try {
      setUsage(await measureMedia());
    } catch (err) {
      console.warn("Couldn't measure storage:", err);
    }
  }, []);

  useEffect(() => {
    void measure();
  }, [measure]);

  const handleClear = async () => {
    if (!usage?.unusedCount) return;
    const ok = await showConfirm(
      "Clear unused pictures",
      `Delete ${usage.unusedCount === 1 ? "1 picture or video" : `${usage.unusedCount} pictures and videos`} that no chat, character, world or profile shows any more (${formatBytes(usage.unusedBytes)})? This can't be undone, except by restoring a backup that has them.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      const { count, bytes } = await clearUnusedMedia();
      toast.success(`Cleared ${plural(count, "unused picture")}, ${formatBytes(bytes)}.`);
    } catch (err: any) {
      toast.error(err?.message || "Couldn't clear the pictures.");
    } finally {
      setBusy(false);
      void measure();
    }
  };

  return (
    <>
      <div className="p-5 flex gap-5 items-start">
        <div className="w-11 h-11 rounded-[10px] bg-secondary text-muted-foreground grid place-items-center flex-none">
          <FaHdd size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-[15px] text-foreground">Storage</div>
          <p className="text-[13px] text-muted-foreground mt-1 leading-relaxed">
            Pictures and videos kept in this browser. Deleting a chat, character or adventure clears the pictures nothing else shows;
            pictures in a save folder on your computer aren't counted or touched.
          </p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs" aria-label="Storage used">
            <dt className="text-subtle">Pictures and videos</dt>
            <dd data-testid="storage-media">{usage ? `${usage.count} · ${formatBytes(usage.bytes)}` : "Measuring..."}</dd>
            <dt className="text-subtle">Not shown anywhere</dt>
            <dd data-testid="storage-unused">{usage ? `${usage.unusedCount} · ${formatBytes(usage.unusedBytes)}` : "..."}</dd>
            {usage?.usage != null && (
              <>
                <dt className="text-subtle">The whole app</dt>
                <dd>{formatBytes(usage.usage)}{usage.quota ? ` of ${formatBytes(usage.quota)} allowed` : ""}</dd>
              </>
            )}
          </dl>
        </div>
      </div>
      <div className="p-4 flex gap-2.5">
        <Button variant="outline" onClick={handleClear} disabled={busy || !usage?.unusedCount}>
          <FaBroom /> {busy ? "Clearing..." : "Clear unused pictures"}
        </Button>
      </div>
    </>
  );
};

export default StorageSection;
