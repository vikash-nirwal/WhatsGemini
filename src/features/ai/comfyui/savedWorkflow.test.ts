import { createFakeComfy } from "./fakeServer";
import { listSavedWorkflows, readSavedWorkflow } from "./client";
import { convertUiWorkflow, NodeInfo, UiWorkflow } from "./savedWorkflow";
import { suggestMappings } from "./workflow";

const INFOS: Record<string, NodeInfo> = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [["a.safetensors", "b.safetensors"]] } } },
  CLIPTextEncode: { input: { required: { text: ["STRING", { multiline: true }], clip: ["CLIP"] } } },
  EmptyLatentImage: { input: { required: { width: ["INT", { default: 512 }], height: ["INT", { default: 512 }], batch_size: ["INT", { default: 1 }] } } },
  KSampler: {
    input: {
      required: {
        model: ["MODEL"],
        seed: ["INT", { default: 0, control_after_generate: true }],
        steps: ["INT", { default: 20 }],
        cfg: ["FLOAT", { default: 8 }],
        sampler_name: [["euler", "dpmpp_2m"]],
        positive: ["CONDITIONING"],
        latent_image: ["LATENT"],
      },
      optional: { denoise: ["FLOAT", { default: 1 }] },
    },
  },
  ImageInvert: { input: { required: { image: ["IMAGE"] } } },
  LoadImage: { input: { required: { image: [["x.png"], { image_upload: true }] }, optional: { note: ["STRING", {}] } } },
  SaveImage: { input: { required: { images: ["IMAGE"], filename_prefix: ["STRING", { default: "ComfyUI" }] } }, output_node: true },
  Resize: { input: { required: { mode: ["COMFY_DYNAMICCOMBO_V3", { options: [{ key: "none" }, { key: "by", inputs: { required: { scale: ["FLOAT", { default: 1 }] } } }] }], image: ["IMAGE"] } } },
};

const field = (name: string, link: number | null = null) => ({ name, type: "X", widget: { name }, link });
const save = (link: number) => ({ id: 9, type: "SaveImage", inputs: [{ name: "images", type: "IMAGE", link }], widgets_values: ["Kindred"] });

const GRAPH: UiWorkflow = {
  nodes: [
    { id: 4, type: "CheckpointLoaderSimple", widgets_values: ["b.safetensors"] },
    { id: 6, type: "CLIPTextEncode", title: "The prompt", inputs: [{ name: "clip", type: "CLIP", link: 1 }], widgets_values: ["a cat"] },
    { id: 5, type: "EmptyLatentImage", widgets_values: [1024, 768, 1] },
    {
      id: 3,
      type: "KSampler",
      inputs: [{ name: "model", type: "MODEL", link: 2 }, { name: "positive", type: "CONDITIONING", link: 3 }, { name: "latent_image", type: "LATENT", link: 4 }],
      widgets_values: [42, "randomize", 8, 1.5, "dpmpp_2m"],
    },
    { id: 20, type: "Reroute", inputs: [{ name: "", type: "*", link: 5 }] },
    { id: 21, type: "ImageInvert", mode: 4, inputs: [{ name: "image", type: "IMAGE", link: 6 }], outputs: [{ type: "IMAGE" }] },
    save(7),
    { id: 30, type: "MarkdownNote", widgets_values: ["hello"] },
    { id: 31, type: "Some Editor Panel (rgthree)" },
  ],
  links: [
    [1, 4, 1, 6, 0, "CLIP"],
    [2, 4, 0, 3, 0, "MODEL"],
    [3, 6, 0, 3, 1, "CONDITIONING"],
    [4, 5, 0, 3, 2, "LATENT"],
    [5, 3, 0, 20, 0, "*"],
    [6, 20, 0, 21, 0, "IMAGE"],
    [7, 21, 0, 9, 0, "IMAGE"],
  ],
};

describe("convertUiWorkflow", () => {
  it("names the saved values, skips the seed control and sees through reroutes and bypassed nodes", () => {
    const { workflow, unsure } = convertUiWorkflow(GRAPH, INFOS);
    expect(Object.keys(workflow).sort()).toEqual(["3", "4", "5", "6", "9"]);
    // denoise wasn't saved (the node is older than it), so it gets its default.
    expect(workflow["3"].inputs).toEqual({ seed: 42, steps: 8, cfg: 1.5, sampler_name: "dpmpp_2m", denoise: 1, model: ["4", 0], positive: ["6", 0], latent_image: ["5", 0] });
    expect(workflow["6"]).toEqual({ class_type: "CLIPTextEncode", inputs: { text: "a cat", clip: ["4", 1] }, _meta: { title: "The prompt" } });
    expect(workflow["9"].inputs).toEqual({ filename_prefix: "Kindred", images: ["3", 0] });
    expect(unsure).toEqual([]);
    expect(suggestMappings(workflow)).toEqual(expect.arrayContaining([{ placeholder: "positivePrompt", nodeId: "6", input: "text" }, { placeholder: "width", nodeId: "5", input: "width" }]));
  });

  it("drops the wires of a muted node and says what's missing", () => {
    const muted = { ...GRAPH, nodes: GRAPH.nodes.map((n) => (n.id === 6 ? { ...n, mode: 2 } : n)) };
    const { workflow, unsure } = convertUiWorkflow(muted, INFOS);
    expect(workflow["6"]).toBeUndefined();
    expect(workflow["3"].inputs.positive).toBeUndefined();
    expect(unsure).toEqual(["KSampler"]);
  });

  it("puts a primitive's value in the field it's wired to", () => {
    const { workflow } = convertUiWorkflow(
      {
        nodes: [{ id: 1, type: "PrimitiveNode", widgets_values: [99, "fixed"] }, { id: 2, type: "EmptyLatentImage", inputs: [field("width", 1)], widgets_values: [512, 640, 1] }, save(2)],
        links: [[1, 1, 0, 2, 0, "INT"], [2, 2, 0, 9, 0, "IMAGE"]],
      },
      INFOS
    );
    expect(workflow["2"].inputs).toEqual({ width: 99, height: 640, batch_size: 1 });
  });

  it("reads a dropdown's own fields and steps over the upload button", () => {
    const { workflow } = convertUiWorkflow(
      {
        nodes: [
          { id: 1, type: "LoadImage", widgets_values: ["me.png", "image", "hi"] },
          { id: 2, type: "Resize", inputs: [{ name: "image", type: "IMAGE", link: 1 }], widgets_values: ["by", 0.5] },
          save(2),
        ],
        links: [[1, 1, 0, 2, 0, "IMAGE"], [2, 2, 0, 9, 0, "IMAGE"]],
      },
      INFOS
    );
    expect(workflow["1"].inputs).toEqual({ image: "me.png", note: "hi" });
    expect(workflow["2"].inputs).toEqual({ mode: "by", "mode.scale": 0.5, image: ["1", 0] });
  });

  // The value typed on a subgraph's box wins over the one inside, whichever
  // way the ComfyUI version saved it.
  const withSubgraph = (instance: Record<string, unknown>): UiWorkflow => ({
    nodes: [{ id: 57, type: "sub-1", inputs: [field("width")], ...instance }, save(1)],
    links: [[1, 57, 0, 9, 0, "IMAGE"]],
    definitions: {
      subgraphs: [
        {
          id: "sub-1",
          inputNode: { id: -10 },
          inputs: [{ name: "width", linkIds: [10] }],
          outputs: [{ name: "IMAGE", linkIds: [11] }],
          nodes: [{ id: 2, type: "EmptyLatentImage", inputs: [field("width", 10), field("height")], widgets_values: [512, 512, 1] }],
          links: [{ id: 10, origin_id: -10, origin_slot: 0 }, { id: 11, origin_id: 2, origin_slot: 0 }],
        },
      ],
    },
  });

  it.each([
    ["by its list of shown fields", { properties: { proxyWidgets: [["-1", "width"], ["2", "height"]] }, widgets_values: [1024, 768] }, 1024, 768],
    ["in the order of its inputs", { widgets_values: [1024] }, 1024, 512],
    ["with only the inside's own values", { properties: { proxyWidgets: [["2", "height"]] } }, 512, 512],
  ])("opens a subgraph saved %s", (_how, instance, width, height) => {
    const { workflow } = convertUiWorkflow(withSubgraph(instance), INFOS);
    expect(workflow["57:2"].inputs).toEqual({ width, height, batch_size: 1 });
    expect(workflow["9"].inputs.images).toEqual(["57:2", 0]);
  });

  it("says which node is missing, and when nothing is saved", () => {
    expect(() => convertUiWorkflow(GRAPH, { ...INFOS, KSampler: undefined })).toThrow(/"KSampler", which isn't installed/);
    expect(() => convertUiWorkflow({ nodes: [GRAPH.nodes[0]] }, INFOS)).toThrow(/never saves a picture/);
  });
});

describe("ComfyUI's saved workflows", () => {
  const use = (options: Parameters<typeof createFakeComfy>[0]) => {
    const fake = createFakeComfy(options);
    (global as any).fetch = jest.fn(fake.fetch);
    return fake;
  };

  it("lists the saved files by name, without hidden ones, and none when nothing was ever saved", async () => {
    use({ savedWorkflows: { "b.json": {}, "People/A 10.json": {}, "People/A 2.json": {}, ".index.json": {}, "notes.txt": {} } });
    expect(await listSavedWorkflows("http://127.0.0.1:8188")).toEqual(["b.json", "People/A 2.json", "People/A 10.json"]);
    use({});
    expect(await listSavedWorkflows("http://127.0.0.1:8188")).toEqual([]);
  });

  it("reads one in either format", async () => {
    const api = { "9": { class_type: "SaveImage", inputs: {} } };
    const fake = use({ savedWorkflows: { "People/Cat 1.json": GRAPH, "api.json": api }, knownNodes: INFOS });
    expect((await readSavedWorkflow("http://127.0.0.1:8188", "People/Cat 1.json")).workflow["5"].inputs.width).toBe(1024);
    expect(fake.calls[0].path).toBe("/userdata/workflows%2FPeople%2FCat%201.json");
    expect((await readSavedWorkflow("http://127.0.0.1:8188", "api.json")).workflow).toEqual(api);
    await expect(readSavedWorkflow("http://127.0.0.1:8188", "gone.json")).rejects.toThrow(/"gone" is no longer in ComfyUI/);
  });
});
