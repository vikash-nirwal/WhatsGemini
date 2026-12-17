import React from "react";
import { SettingsCard, SettingsCardHeader, SettingsRow } from "src/components/molecules/settings-card";
import { SegmentedControl } from "src/components/molecules/SegmentedControl";
import { useAppDispatch, useAppSelector } from "src/store/hooks";
import { HelperJob, JobModelChoice, setJobModel } from "src/features/settingsSlice";
import { CHEAP_BACKGROUND_MODELS } from "src/utils/constants";

const JOBS: { job: HelperJob; label: string; hint: string }[] = [
  { job: "memory", label: "Memory", hint: "What characters learn and remember about you, and where things stand." },
  { job: "summaries", label: "Summaries", hint: "Shortening long chats, chapter recaps and \"Previously on\"." },
  { job: "helpers", label: "Other helper work", hint: "Reply ideas, plan and story checks, diaries and the rest that runs in the background." },
];

const CHOICES: { value: JobModelChoice; label: string }[] = [
  { value: "background", label: "Background model" },
  { value: "chat", label: "Chat model" },
];

// Models per job (#288): one place that says which model does what, and
// lets memory, summaries and the other helper work each use the background
// model or the chat model. Replies and picture prompts have their own
// settings above; this lists them so the whole picture is in one place.
const ModelsPerJob: React.FC = () => {
  const dispatch = useAppDispatch();
  const { chatProvider, selectedModel, helperProvider, helperModel, picturePromptProvider, picturePromptModel, jobModels } = useAppSelector((s) => s.settings);
  const background = helperProvider && helperModel ? `${helperModel} (${helperProvider})` : `${CHEAP_BACKGROUND_MODELS[chatProvider] || selectedModel} (${chatProvider})`;
  const chat = `${selectedModel} (${chatProvider})`;
  const pictures = picturePromptProvider === "helper" ? background : picturePromptProvider && picturePromptModel ? `${picturePromptModel} (${picturePromptProvider})` : chat;

  return (
    <SettingsCard>
      <div className="p-5">
        <SettingsCardHeader title="Models per job" hint="Which model does each job. A character's own model, when set, still answers for them." />
        <dl aria-label="Who does what" className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-muted-foreground">Replies</dt>
          <dd className="font-medium text-foreground">{chat}</dd>
          <dt className="text-muted-foreground">Picture prompts</dt>
          <dd className="font-medium text-foreground">{pictures}</dd>
          {JOBS.map(({ job, label }) => (
            <React.Fragment key={job}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium text-foreground">{jobModels[job] === "chat" ? chat : background}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
      {JOBS.map(({ job, label, hint }) => (
        <SettingsRow key={job} label={label} hint={hint} align="start">
          <div role="group" aria-label={`${label} model`}>
            <SegmentedControl value={jobModels[job] || "background"} onChange={(v) => dispatch(setJobModel({ job, model: v as JobModelChoice }))} options={CHOICES} />
          </div>
        </SettingsRow>
      ))}
    </SettingsCard>
  );
};

export default ModelsPerJob;
