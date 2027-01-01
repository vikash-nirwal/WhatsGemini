import fs from "fs";
import path from "path";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, openRoute } from "./fixtures";
import { COMFY_URL, mockComfyUI } from "./comfyui";

// ComfyUI settings (#39) inside the app, against a page.route mock of the
// server. The settings rows only appear once "comfyui" is registered as an
// image provider and ImageGenerationSettings renders <ComfyUISettings />,
// which happens when the ComfyUI lane is merged. Until registry.ts lists the
// adapter, these tests are skipped rather than failing.
const INTEGRATED = fs
  .readFileSync(path.join(__dirname, "..", "src/features/ai/providers/registry.ts"), "utf8")
  .includes("comfyuiAdapter");

const IPADAPTER_NODES = {
  IPAdapterUnifiedLoaderFaceID: { input: { required: {} } },
  IPAdapterFaceID: { input: { required: {} } },
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [["juggernautXL_v9.safetensors", "ponyDiffusionV6XL.safetensors"]] } } },
  LoraLoader: { input: { required: { lora_name: [["aria_v1.safetensors"]] } } },
  UNETLoader: { input: { required: { unet_name: [["flux-2-klein-4b-fp8.safetensors", "z_image_turbo_bf16.safetensors"]] } } },
};

const SIMPLE_WORKFLOW = {
  "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "mine.safetensors" } },
  "6": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
  "3": { class_type: "KSampler", inputs: { seed: 1, positive: ["6", 0], model: ["4", 0] } },
};

test.describe("ComfyUI settings", () => {
  test.skip(!INTEGRATED, "ComfyUI isn't registered in registry.ts yet; runs once the ComfyUI lane is merged.");

  test.beforeEach(async ({ page }) => {
    await openRoute(page, "/settings/image");
    await page.getByRole("button", { name: "ComfyUI (local)" }).click();
    await expect(page.getByRole("textbox", { name: "ComfyUI server URL" })).toHaveValue(COMFY_URL);
  });

  test("tests the connection and offers the installed models", async ({ page }) => {
    const comfy = await mockComfyUI(page, { knownNodes: IPADAPTER_NODES });

    await page.getByRole("button", { name: "Test connection" }).click();

    await expect(page.getByTestId("comfyui-connection-status")).toHaveText(/Connected to ComfyUI 0\.3\.60, cuda:0 NVIDIA GeForce RTX 3060 \(12 GB\)\.$/);
    expect(comfy.sequence()).toContain("GET /system_stats");
    // Klein's checkpoint is a dropdown of the UNET files only.
    const klein = page.getByRole("combobox", { name: "Checkpoint for FLUX.2 Klein 4B (reference photo)" });
    await expect(klein).toHaveText("flux-2-klein-4b-fp8.safetensors");
    await klein.click();
    await expect(page.getByRole("option", { name: "z_image_turbo_bf16.safetensors" })).toBeVisible();
    await expect(page.getByRole("option", { name: "juggernautXL_v9.safetensors" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // The art styles pick from the SDXL checkpoints.
    await expect(page.getByRole("combobox", { name: "Checkpoint for Realistic characters" })).toHaveText("juggernautXL_v9.safetensors");
  });

  test("explains CORS when ComfyUI runs without --enable-cors-header", async ({ page }) => {
    await mockComfyUI(page, { noCors: true });

    await page.getByRole("button", { name: "Test connection" }).click();

    await expect(page.getByTestId("comfyui-connection-status")).toHaveText(/CORS.*--enable-cors-header/);
  });

  test("generates a test picture", async ({ page }) => {
    const comfy = await mockComfyUI(page);

    await page.getByRole("button", { name: "Generate a test picture" }).click();

    await expect(page.getByRole("img", { name: "ComfyUI test result" })).toBeVisible();
    // Without the lists loading when the settings opened, which may still be under way.
    const generation = comfy.sequence().filter((r) => !r.startsWith("GET /object_info/") && r !== "GET /system_stats" && r !== "GET /userdata");
    expect(generation).toEqual(["POST /prompt", "GET /history/e2e-prompt-1", "GET /history/e2e-prompt-1", "GET /view"]);
  });

  // Saved the way ComfyUI's editor saves it: values without names.
  test("picks a workflow saved in ComfyUI and draws with it", async ({ page }) => {
    const comfy = await mockComfyUI(page, {
      knownNodes: {
        ...IPADAPTER_NODES,
        CLIPTextEncode: { input: { required: { text: ["STRING", {}], clip: ["CLIP"] } } },
        KSampler: { input: { required: { model: ["MODEL"], seed: ["INT", { control_after_generate: true }], steps: ["INT", {}], positive: ["CONDITIONING"] } } },
        SaveImage: { input: { required: { images: ["IMAGE"], filename_prefix: ["STRING", {}] } }, output_node: true },
      },
      savedWorkflows: {
        "Portraits/My look.json": {
          nodes: [
            { id: 4, type: "CheckpointLoaderSimple", widgets_values: ["juggernautXL_v9.safetensors"] },
            { id: 6, type: "CLIPTextEncode", inputs: [{ name: "clip", type: "CLIP", link: 1 }], widgets_values: ["old prompt"] },
            { id: 3, type: "KSampler", inputs: [{ name: "model", type: "MODEL", link: 2 }, { name: "positive", type: "CONDITIONING", link: 3 }], widgets_values: [7, "fixed", 9] },
            { id: 9, type: "SaveImage", inputs: [{ name: "images", type: "IMAGE", link: 4 }], widgets_values: ["Kindred"] },
          ],
          links: [[1, 4, 1, 6, 0, "CLIP"], [2, 4, 0, 3, 0, "MODEL"], [3, 6, 0, 3, 1, "CONDITIONING"], [4, 3, 0, 9, 0, "IMAGE"]],
        },
      },
    });
    await page.getByRole("button", { name: "Test connection" }).click();
    await page.getByRole("combobox", { name: "Workflow saved in ComfyUI" }).click();
    await page.getByRole("option", { name: "Portraits/My look" }).click();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("comfyui-import-status")).toHaveText(/Added "Portraits\/My look"\. Found: Seed, Prompt, Checkpoint/);

    await page.getByRole("combobox", { name: "Workflow without a reference" }).click();
    await page.getByRole("option", { name: "Portraits/My look" }).click();
    await page.getByRole("button", { name: "Generate a test picture" }).click();
    await expect(page.getByRole("img", { name: "ComfyUI test result" })).toBeVisible();
    const queued = comfy.queuedWorkflow();
    expect(queued["6"].inputs.text).toContain("A portrait photo of a smiling person");
    expect(queued["3"].inputs).toMatchObject({ steps: 9, model: ["4", 0], positive: ["6", 0] });
  });

  test("shows how picture prompts are worded, following the checkpoint", async ({ page }) => {
    // The checkpoint is picked from the server's installed files.
    await mockComfyUI(page, { knownNodes: IPADAPTER_NODES });
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByTestId("comfyui-connection-status")).toHaveText(/Connected to ComfyUI/);
    const style = page.getByTestId("prompt-style");
    await expect(style).toContainText('Without a photo: Detailed photo prose (Z-Image, Krea 2), for ComfyUI running the "Z-Image Turbo text to image" workflow');
    await expect(style).toContainText("With a reference photo: FLUX prose");
    await page.getByRole("combobox", { name: "Workflow without a reference" }).click();
    await page.getByRole("option", { name: "SDXL text to image" }).click();
    await expect(style).toContainText("Without a photo: SDXL phrases");
    // The installed files come as a dropdown once the server lists them.
    await page.getByRole("combobox", { name: "Checkpoint for SDXL text to image" }).click();
    await page.getByRole("option", { name: "ponyDiffusionV6XL.safetensors" }).click();
    await expect(style).toContainText("Without a photo: Pony score tags");
  });

  test("takes a prompt style and notes for each model it runs", async ({ page }) => {
    await page.getByRole("combobox", { name: "Workflow without a reference" }).click();
    await page.getByRole("option", { name: "SDXL text to image" }).click();
    const notes = page.getByTestId("comfyui-model-notes");
    const style = notes.getByRole("combobox", { name: "Prompt style for sd_xl_base_1.0.safetensors" });
    await expect(style).toHaveText("Auto: SDXL phrases");
    await style.click();
    await page.getByRole("option", { name: "Pony score tags" }).click();
    await expect(page.getByTestId("prompt-style")).toContainText("Without a photo: Pony score tags");
    await notes.getByRole("textbox", { name: "Prompt notes for sd_xl_base_1.0.safetensors" }).fill("Keep it short.");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("comfyui_settings") || "{}").modelNotes)).toEqual({ "sd_xl_base_1.0.safetensors": { style: "pony", notes: "Keep it short." } });
  });

  test("offers choosing 18+ by the scene once an 18+ workflow is set", async ({ page }) => {
    await expect(page.getByRole("group", { name: "Choose 18+ by the scene" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Workflow for 18+ pictures, no photo" }).click();
    await page.getByRole("option", { name: "SDXL text to image" }).click();
    const choose = page.getByRole("group", { name: "Choose 18+ by the scene" });
    await expect(choose.getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
    await choose.getByRole("button", { name: "Off" }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("comfyui_settings") || "{}"))).toMatchObject({ adultTextTemplateId: "sdxl-txt2img", adultByScene: false });
  });

  test("keeps its choices after a reload", async ({ page }) => {
    await page.getByRole("textbox", { name: "ComfyUI seed" }).fill("777");
    await page.reload();
    await page.getByRole("button", { name: "ComfyUI (local)" }).click();
    await expect(page.getByRole("textbox", { name: "ComfyUI seed" })).toHaveValue("777");
  });

  // Only this component's rows (a11y.spec.ts scans the whole page), with
  // the connection status and an imported workflow's mapping editor showing.
  test("has no accessibility violations", async ({ page }) => {
    await mockComfyUI(page, { knownNodes: IPADAPTER_NODES, savedWorkflows: { "Mine.json": SIMPLE_WORKFLOW } });
    await page.getByRole("button", { name: "Test connection" }).click();
    await expect(page.getByTestId("comfyui-connection-status")).toHaveText(/Connected/);
    await expect(page.getByRole("combobox", { name: "Workflow saved in ComfyUI" })).toBeVisible();
    await page.getByRole("textbox", { name: "Workflow JSON" }).fill(JSON.stringify(SIMPLE_WORKFLOW));
    await page.getByRole("button", { name: "Import pasted JSON" }).click();
    await expect(page.getByTestId("comfyui-mapping-editor")).toBeVisible();

    const results = await new AxeBuilder({ page })
      .include(".comfyui-settings-row")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
});
