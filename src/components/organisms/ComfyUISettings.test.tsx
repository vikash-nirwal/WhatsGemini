import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ComfyUISettings from "./ComfyUISettings";
import { createFakeComfy } from "src/features/ai/comfyui/fakeServer";
import { DEFAULT_COMFYUI_SETTINGS, loadComfySettings, loadCustomWorkflows, saveComfySettings } from "src/features/ai/comfyui/settings";

// CRA's Jest can't resolve Radix's package subpath exports, so the
// Radix-backed Select is swapped for a native one (same props).
jest.mock("src/components/molecules/form-controls", () => ({
  Select: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
  TextInput: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  TextArea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));

const SIMPLE_WORKFLOW = {
  "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "mine.safetensors" } },
  "6": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
  "3": { class_type: "KSampler", inputs: { seed: 1, positive: ["6", 0], model: ["4", 0] } },
};

// The model lists load when the settings open. Unless a test installs its
// own fake server, ComfyUI can't be reached, so the fields stay text inputs.
beforeEach(() => {
  localStorage.clear();
  (global as any).fetch = jest.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
});

const SDXL = { ...DEFAULT_COMFYUI_SETTINGS, referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" };

const optionsOf = (label: string) =>
  within(screen.getByLabelText(label))
    .getAllByRole("option")
    .map((o) => o.textContent);

describe("ComfyUISettings", () => {
  it("saves the server URL and seed to its own settings as they're typed", () => {
    render(<ComfyUISettings />);

    fireEvent.change(screen.getByLabelText("ComfyUI server URL"), { target: { value: "http://192.168.1.20:8188" } });
    fireEvent.change(screen.getByLabelText("ComfyUI seed"), { target: { value: "12a3" } });

    expect(loadComfySettings()).toMatchObject({ serverUrl: "http://192.168.1.20:8188", seed: "123" });
  });

  it("shows the model fields and requirements of the picked workflows", () => {
    render(<ComfyUISettings />);
    expect(screen.getByLabelText("Checkpoint for FLUX.2 Klein 4B (reference photo)")).toBeInTheDocument();
    expect(screen.getByLabelText("Checkpoint for Z-Image Turbo text to image")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Workflow with a reference photo"), { target: { value: "flux-kontext-gguf" } });

    expect(loadComfySettings().referenceTemplateId).toBe("flux-kontext-gguf");
    expect(screen.queryByLabelText("Checkpoint for FLUX.2 Klein 4B (reference photo)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Checkpoint for FLUX.1 Kontext dev (GGUF)"), { target: { value: "kontext-Q3.gguf" } });
    expect(loadComfySettings().templateOptions["flux-kontext-gguf"]).toEqual({ checkpoint: "kontext-Q3.gguf" });
    expect(screen.getByTestId("comfyui-setup-note").textContent).toMatch(/ComfyUI-GGUF/);
  });

  it("offers only text-only workflows for pictures without a reference", () => {
    render(<ComfyUISettings />);
    const options = within(screen.getByLabelText("Workflow without a reference"))
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(["z-image-turbo-txt2img", "sdxl-txt2img"]);
  });

  it("tests the connection, reports the device and flags a missing custom node pack", async () => {
    const fake = createFakeComfy({
      knownNodes: { CheckpointLoaderSimple: { input: { required: { ckpt_name: [["juggernautXL.safetensors", "pony.safetensors"]] } } } },
    });
    (global as any).fetch = jest.fn(fake.fetch);
    saveComfySettings(SDXL);
    render(<ComfyUISettings />);

    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

    const status = await screen.findByText(/Connected to ComfyUI 0\.3\.60, mps \(16 GB\)/);
    expect(status.textContent).toMatch(/Missing nodes: IPAdapterUnifiedLoaderFaceID, IPAdapterFaceID/);
    expect(screen.getByTestId("comfyui-requirements-sdxl-faceid").textContent).toMatch(/ComfyUI_IPAdapter_plus \(not installed\)/);
    expect(fake.paths()).toContain("GET /system_stats");
    // The installed checkpoints become a dropdown; the default isn't installed.
    expect(optionsOf("Checkpoint for SDXL + IP-Adapter FaceID")).toEqual([
      "sd_xl_base_1.0.safetensors (not installed)",
      "juggernautXL.safetensors",
      "pony.safetensors",
    ]);
  });

  it("loads each workflow's own model files when the settings open", async () => {
    const fake = createFakeComfy({
      knownNodes: {
        CheckpointLoaderSimple: { input: { required: { ckpt_name: [["RealVisXL_V5.0.safetensors"]] } } },
        UNETLoader: { input: { required: { unet_name: [["flux-2-klein-4b-fp8.safetensors", "z_image_turbo_bf16.safetensors"]] } } },
        LoraLoaderModelOnly: { input: { required: { lora_name: ["COMBO", { options: ["klein-style.safetensors"] }] } } },
      },
    });
    (global as any).fetch = jest.fn(fake.fetch);
    saveComfySettings({ ...DEFAULT_COMFYUI_SETTINGS, templateOptions: { "flux2-klein-4b-reference": { lora: "gone.safetensors" } } });
    render(<ComfyUISettings />);

    // UNET files only: an SDXL checkpoint can't run in Klein.
    await waitFor(() => expect(screen.getByLabelText("Checkpoint for FLUX.2 Klein 4B (reference photo)").tagName).toBe("SELECT"));
    expect(optionsOf("Checkpoint for FLUX.2 Klein 4B (reference photo)")).toEqual(["flux-2-klein-4b-fp8.safetensors", "z_image_turbo_bf16.safetensors"]);
    expect((screen.getByLabelText("Checkpoint for Z-Image Turbo text to image") as HTMLSelectElement).value).toBe("z_image_turbo_bf16.safetensors");
    expect(optionsOf("LoRA for FLUX.2 Klein 4B (reference photo)")).toEqual(["None", "gone.safetensors (not installed)", "klein-style.safetensors"]);
    expect(optionsOf("LoRA for Z-Image Turbo text to image")).toEqual(["None", "klein-style.safetensors"]);
    // The art styles pick from the SDXL checkpoints, and realistic got a guess.
    expect(optionsOf("Checkpoint for Realistic characters")).toEqual(["The workflow's checkpoint", "RealVisXL_V5.0.safetensors"]);
    expect(loadComfySettings().styleOptions.realistic?.checkpoint).toBe("RealVisXL_V5.0.safetensors");
    expect(fake.paths()[0]).toBe("GET /system_stats");

    fireEvent.change(screen.getByLabelText("LoRA for FLUX.2 Klein 4B (reference photo)"), { target: { value: "" } });
    expect(loadComfySettings().templateOptions["flux2-klein-4b-reference"].lora).toBe("");
  });

  it("tries an unreachable ComfyUI once on open and keeps the text fields", async () => {
    render(<ComfyUISettings />);

    // One request and the probe that explains its failure, not one per loader.
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Checkpoint for FLUX.2 Klein 4B (reference photo)").tagName).toBe("INPUT");
  });

  it("says the negative prompt isn't used by cfg 1 workflows", () => {
    render(<ComfyUISettings />);
    expect(screen.queryByLabelText("ComfyUI negative prompt")).not.toBeInTheDocument();
    expect(screen.getByTestId("comfyui-no-negative")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Workflow without a reference"), { target: { value: "sdxl-txt2img" } });
    expect(screen.getByLabelText("ComfyUI negative prompt")).toBeInTheDocument();
    expect(screen.getByText(/FLUX\.2 Klein 4B \(reference photo\) doesn't use it/)).toBeInTheDocument();
  });

  it("shows the CORS hint when ComfyUI runs without --enable-cors-header", async () => {
    (global as any).fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.mode === "no-cors") return { ok: false, status: 0 };
      throw new TypeError("Failed to fetch");
    });
    render(<ComfyUISettings />);

    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/--enable-cors-header/);
  });

  it("imports a pasted API workflow with guessed mappings and can delete it", () => {
    render(<ComfyUISettings />);

    fireEvent.change(screen.getByLabelText("Name for the imported workflow"), { target: { value: "My SD 1.5" } });
    fireEvent.change(screen.getByLabelText("Workflow JSON"), { target: { value: JSON.stringify(SIMPLE_WORKFLOW) } });
    fireEvent.click(screen.getByRole("button", { name: "Import pasted JSON" }));

    expect(screen.getByTestId("comfyui-import-status").textContent).toMatch(/Imported "My SD 1\.5".*Prompt.*Checkpoint/);
    const [stored] = loadCustomWorkflows();
    expect(stored.name).toBe("My SD 1.5");
    expect(stored.mappings).toEqual(
      expect.arrayContaining([
        { placeholder: "positivePrompt", nodeId: "6", input: "text" },
        { placeholder: "seed", nodeId: "3", input: "seed" },
        { placeholder: "checkpoint", nodeId: "4", input: "ckpt_name" },
      ])
    );
    expect(screen.getByTestId("comfyui-mapping-editor")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete My SD 1.5" }));
    expect(loadCustomWorkflows()).toEqual([]);
  });

  it("adds a workflow saved in ComfyUI, and reads it again in place", async () => {
    const savedWorkflows: Record<string, unknown> = { "People/Mine.json": SIMPLE_WORKFLOW };
    (global as any).fetch = jest.fn(createFakeComfy({ savedWorkflows }).fetch);
    render(<ComfyUISettings />);

    const list = await screen.findByLabelText("Workflow saved in ComfyUI");
    expect(optionsOf("Workflow saved in ComfyUI")).toEqual(["Pick a saved workflow…", "People/Mine"]);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    fireEvent.change(list, { target: { value: "People/Mine.json" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect((await screen.findByText(/Added "People\/Mine"/)).textContent).toMatch(/Found: Seed, Prompt, Checkpoint/);
    const [added] = loadCustomWorkflows();
    expect(optionsOf("Workflow without a reference")).toContain("People/Mine");
    // The seed is turned off by hand, then the workflow changes in ComfyUI.
    fireEvent.change(screen.getByLabelText("Seed goes to"), { target: { value: "" } });
    // A missing prompt is looked for again.
    fireEvent.change(screen.getByLabelText("Prompt goes to"), { target: { value: "" } });
    savedWorkflows["People/Mine.json"] = { ...SIMPLE_WORKFLOW, "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "newer.safetensors" } } };
    fireEvent.click(screen.getByRole("button", { name: "Update" }));

    await screen.findByText(/Updated "People\/Mine"/);
    const after = loadCustomWorkflows();
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(added.id);
    expect(after[0].workflow["4"].inputs.ckpt_name).toBe("newer.safetensors");
    expect(after[0].mappings.map((m) => m.placeholder).sort()).toEqual(["checkpoint", "positivePrompt"]);
  });

  it("says when the saved workflows can't be read, or there are none", async () => {
    const { unmount } = render(<ComfyUISettings />);
    expect(screen.getByTestId("comfyui-no-saved").textContent).toMatch(/test the connection/);
    unmount();
    (global as any).fetch = jest.fn(createFakeComfy().fetch);
    render(<ComfyUISettings />);
    await screen.findByText(/No workflows are saved/);
  });

  it("refuses a UI-format workflow and says how to export the right one", () => {
    render(<ComfyUISettings />);

    fireEvent.change(screen.getByLabelText("Workflow JSON"), { target: { value: JSON.stringify({ nodes: [], links: [] }) } });
    fireEvent.click(screen.getByRole("button", { name: "Import pasted JSON" }));

    expect(screen.getByRole("alert").textContent).toMatch(/Export \(API\)/);
    expect(loadCustomWorkflows()).toEqual([]);
  });

  it("generates a test picture through the adapter", async () => {
    const fake = createFakeComfy({ pendingPolls: 0 });
    (global as any).fetch = jest.fn(fake.fetch);
    render(<ComfyUISettings />);

    fireEvent.click(screen.getByRole("button", { name: "Generate a test picture" }));

    const img = await screen.findByAltText("ComfyUI test result");
    expect(img.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    // Without the lists that load when the settings open.
    expect(fake.paths().filter((p) => !p.startsWith("GET /object_info/") && p !== "GET /system_stats" && p !== "GET /userdata")).toEqual(["POST /prompt", "GET /history/prompt-123", "GET /view"]);
  });

  it("lists the setup needs: launch flag, VRAM and the active templates' nodes", () => {
    render(<ComfyUISettings />);
    const note = screen.getByTestId("comfyui-setup-note").textContent!;
    expect(note).toMatch(/--enable-cors-header/);
    expect(note).toMatch(/8-10 GB/);
    expect(note).toMatch(/10-12 GB/);
    expect(note).toMatch(/qwen_3_4b\.safetensors/);
    expect(note).not.toMatch(/ComfyUI_IPAdapter_plus/);
  });
});
