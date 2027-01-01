import { ComfyNode, ComfyWorkflow, isLink } from "./workflow";

// Turns a workflow as ComfyUI saves it (its editor's format: boxes, wires and
// bare lists of field values) into the API format that can be queued, the way
// the editor's own "Export (API)" does. ComfyUI only does this in its own
// page, not on the server, so the app has to do it to offer a list of the
// saved workflows. Field values are saved without their names; the names and
// their order come from the server's description of each node
// (/object_info/{class}).

export interface UiInput {
  name: string;
  type?: unknown;
  link?: number | null;
  widget?: { name?: string } | null;
}

export interface UiNode {
  id: number | string;
  type: string;
  title?: string;
  mode?: number;
  inputs?: UiInput[];
  outputs?: { name?: string; type?: unknown }[];
  widgets_values?: unknown[] | Record<string, unknown> | null;
  properties?: Record<string, unknown>;
}

interface UiLinkObject {
  id: number;
  origin_id: number | string;
  origin_slot: number;
}

// A link is a list in the older form and an object in subgraphs.
type UiLink = UiLinkObject | [number, number | string, number, ...unknown[]];

interface SubgraphDef {
  id: string;
  nodes: UiNode[];
  links?: UiLink[];
  inputs?: { name: string; linkIds?: number[] }[];
  outputs?: { name?: string; linkIds?: number[] }[];
  inputNode?: { id: number | string };
}

export interface UiWorkflow {
  nodes: UiNode[];
  links?: UiLink[];
  definitions?: { subgraphs?: SubgraphDef[] };
}

export interface NodeInfo {
  input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> };
  input_order?: { required?: string[]; optional?: string[] };
  output_node?: boolean;
}

export const isUiWorkflow = (value: unknown): value is UiWorkflow =>
  Boolean(value) && typeof value === "object" && Array.isArray((value as UiWorkflow).nodes);

const MUTED = 2;
const BYPASSED = 4;
// Boxes that exist only in the editor: the server has never heard of them.
const NOTES = ["Note", "MarkdownNote"];
const EDITOR_ONLY = [...NOTES, "Reroute", "PrimitiveNode", "SetNode", "GetNode"];
// The small "what happens to the seed after each run" field the editor adds
// after a seed. Its value is saved in the list but isn't an input.
const SEED_CONTROLS = ["fixed", "increment", "decrement", "increment-wrap", "randomize"];
const WIDGET_TYPES = ["INT", "FLOAT", "STRING", "BOOLEAN", "COMBO"];
const UPLOAD_FLAGS = ["image_upload", "animated_image_upload", "video_upload", "audio_upload"];
const SUBGRAPH_INPUT_NODE = "-10";

const subgraphsOf = (graph: UiWorkflow): Map<string, SubgraphDef> => new Map((graph.definitions?.subgraphs || []).map((s) => [s.id, s]));

// Every node class the server has to describe before the workflow converts.
export const classesInWorkflow = (graph: UiWorkflow): string[] => {
  const subgraphs = subgraphsOf(graph);
  const nodes = [graph.nodes, ...Array.from(subgraphs.values()).map((s) => s.nodes)].flat();
  return Array.from(new Set(nodes.map((n) => n.type))).filter((t) => t && !subgraphs.has(t) && !EDITOR_ONLY.includes(t));
};

// One level of the workflow: the workflow itself, or the inside of one
// subgraph box, whose nodes get ids like "57:27", as ComfyUI writes them.
interface Scope {
  prefix: string;
  nodes: Map<string, UiNode>;
  links: Map<number, { from: string; slot: number }>;
  inputNodeId?: string;
  def?: SubgraphDef;
  parent?: Scope;
  instance?: UiNode;
}

type Resolved = { ref: [string, number]; node: UiNode; scope: Scope } | { value: unknown };

const scopeOf = (nodes: UiNode[], links: UiLink[] | undefined, rest: Partial<Scope> = {}): Scope => ({
  prefix: "",
  nodes: new Map(nodes.map((n) => [String(n.id), n])),
  links: new Map(
    (links || []).filter(Boolean).map((l) => (Array.isArray(l) ? [l[0], { from: String(l[1]), slot: l[2] }] : [l.id, { from: String(l.origin_id), slot: l.origin_slot }]))
  ),
  ...rest,
});

// The values typed into a subgraph box itself. `proxyWidgets` names the field
// each one belongs to: ["-1", name] is the box's own input, [node, name] a
// field of a node inside. Newer versions leave it out and save the values in
// the order of the subgraph's inputs, counting those that feed a field. A
// missing or empty value means the inside's own.
const instanceValues = (instance: UiNode, def: SubgraphDef): { inputs: Map<string, unknown>; inner: Map<string, unknown> } => {
  const inputs = new Map<string, unknown>();
  const inner = new Map<string, unknown>();
  const values = Array.isArray(instance.widgets_values) ? instance.widgets_values : [];
  const proxies = Array.isArray(instance.properties?.proxyWidgets) ? (instance.properties!.proxyWidgets as [unknown, string][]) : [];
  const fieldLinks = new Set(def.nodes.flatMap((n) => (n.inputs || []).filter((i) => i.widget).map((i) => i.link)));
  const asOwn = (names: string[]) => names.map((name) => ["-1", name] as [unknown, string]);
  const candidates = proxies.length > 0
    ? [proxies, proxies.filter((p) => String(p[0]) === "-1")]
    : [
        asOwn((def.inputs || []).filter((i) => (i.linkIds || []).some((id) => fieldLinks.has(id))).map((i) => i.name)),
        asOwn((instance.inputs || []).filter((i) => i.widget).map((i) => i.name)),
      ];
  const names = candidates.find((c) => c.length === values.length) || [];
  names.forEach(([node, name], i) => {
    if (values[i] === null || values[i] === undefined) return;
    if (String(node) === "-1") inputs.set(name, values[i]);
    else inner.set(`${node}:${name}`, values[i]);
  });
  return { inputs, inner };
};

const isSpec = (spec: unknown): spec is [unknown, Record<string, unknown>?] => Array.isArray(spec) && spec.length > 0;

const defaultOf = (spec: [unknown, Record<string, unknown>?]): unknown => {
  if (spec[1]?.default !== undefined) return spec[1].default;
  const options = Array.isArray(spec[0]) ? spec[0] : spec[1]?.options;
  const first = Array.isArray(options) ? options[0] : undefined;
  // A dropdown that brings its own fields lists objects, known by their key.
  return first && typeof first === "object" ? (first as { key?: string }).key : first;
};

const wrongType = (type: unknown, value: unknown): boolean =>
  ((type === "INT" || type === "FLOAT") && typeof value !== "number") || (type === "BOOLEAN" && typeof value !== "boolean") || (type === "STRING" && typeof value !== "string");

// A node's field values by name. Wires are added over them afterwards.
// `unsure` is set when a value doesn't fit its field, which happens when a
// custom node adds fields the server doesn't mention.
const fieldValues = (node: UiNode, info: NodeInfo, overrides: (name: string) => unknown): { inputs: Record<string, unknown>; unsure: boolean } => {
  const inputs: Record<string, unknown> = {};
  let unsure = false;
  const saved = node.widgets_values;
  const byName = saved && !Array.isArray(saved) ? saved : undefined;
  const list = Array.isArray(saved) ? saved : [];
  let at = 0;
  const shownAsField = (name: string) => (node.inputs || []).some((i) => i.widget && (i.widget.name || i.name) === name);

  const read = (name: string, spec: unknown) => {
    if (!isSpec(spec)) return;
    const [type, options] = spec;
    const dynamic = type === "COMFY_DYNAMICCOMBO_V3";
    const isField = !options?.forceInput && (Array.isArray(type) || dynamic || WIDGET_TYPES.includes(String(type)) || shownAsField(name));
    if (!isField) return;
    let value = byName ? byName[name] : list[at];
    at++;
    if (value === undefined || value === null) value = defaultOf(spec);
    else if (wrongType(type, value)) unsure = true;
    const override = overrides(name);
    if (override !== undefined) value = override;
    // A plain list would read as a wire, so the server takes it wrapped.
    if (value !== undefined) inputs[name] = Array.isArray(value) ? { __value__: value } : value;
    const seedField = options?.control_after_generate || ((name === "seed" || name === "noise_seed") && type === "INT");
    if (seedField && SEED_CONTROLS.includes(String(list[at]))) at++;
    // A dropdown that brings its own fields, which follow it in the list.
    if (dynamic && Array.isArray(options?.options)) {
      const chosen = (options!.options as { key?: string; inputs?: NodeInfo["input"] }[]).find((o) => o.key === value);
      for (const group of [chosen?.inputs?.required, chosen?.inputs?.optional]) {
        for (const [child, childSpec] of Object.entries(group || {})) read(`${name}.${child}`, childSpec);
      }
    }
  };

  for (const group of ["required", "optional"] as const) {
    const specs = info.input?.[group] || {};
    const names = info.input_order?.[group] || Object.keys(specs);
    names.forEach((name) => read(name, specs[name]));
    // The editor's upload button takes a place in the list too.
    if (Object.values(specs).some((s) => isSpec(s) && UPLOAD_FLAGS.some((f) => s[1]?.[f]))) at++;
  }
  // rgthree's Power Lora Loader makes its rows itself, one object per LoRA.
  let loras = 0;
  for (const value of list) {
    if (value && typeof value === "object" && "lora" in value && "on" in value) inputs[`lora_${++loras}`] = value;
  }
  return { inputs, unsure };
};

export interface ConvertedWorkflow {
  workflow: ComfyWorkflow;
  // Nodes with a value that didn't fit its field, or a required one missing
  // (some are made by the editor itself), so they may have come out wrong.
  unsure: string[];
}

export const convertUiWorkflow = (graph: UiWorkflow, infos: Record<string, NodeInfo | undefined>): ConvertedWorkflow => {
  const subgraphs = subgraphsOf(graph);
  const workflow: ComfyWorkflow = {};
  const unsure = new Set<string>();
  const root = scopeOf(graph.nodes, graph.links);
  const insides = new Map<string, Scope>();

  const inside = (scope: Scope, instance: UiNode): Scope => {
    const prefix = `${scope.prefix}${instance.id}:`;
    if (prefix.split(":").length > 20) throw new Error("This workflow's subgraphs are nested too deeply to read.");
    const known = insides.get(prefix);
    if (known) return known;
    const def = subgraphs.get(instance.type)!;
    const made = scopeOf(def.nodes, def.links, { prefix, def, parent: scope, instance, inputNodeId: String(def.inputNode?.id ?? SUBGRAPH_INPUT_NODE) });
    insides.set(prefix, made);
    return made;
  };

  // What a wire brings, seen through everything that only exists in the
  // editor: reroutes, bypassed nodes and subgraph edges.
  const follow = (scope: Scope, linkId: number | null | undefined, depth = 0): Resolved | undefined => {
    const link = linkId === null || linkId === undefined ? undefined : scope.links.get(linkId);
    if (!link || depth > 200) return undefined;
    if (scope.def && link.from === scope.inputNodeId) {
      const name = scope.def.inputs?.[link.slot]?.name;
      const outer = scope.instance!.inputs?.find((i) => i.name === name);
      const brought = follow(scope.parent!, outer?.link, depth + 1);
      if (brought) return brought;
      const typed = name === undefined ? undefined : instanceValue(scope, name);
      return typed === undefined ? undefined : { value: typed };
    }
    const node = scope.nodes.get(link.from);
    if (!node || node.mode === MUTED) return undefined;
    if (node.mode === BYPASSED) {
      const type = node.outputs?.[link.slot]?.type;
      const inputs = node.inputs || [];
      const through = inputs[link.slot]?.type === type ? inputs[link.slot] : inputs.find((i) => i.type === type);
      return follow(scope, through?.link, depth + 1);
    }
    if (node.type === "Reroute") return follow(scope, node.inputs?.[0]?.link, depth + 1);
    if (node.type === "PrimitiveNode") return Array.isArray(node.widgets_values) ? { value: node.widgets_values[0] } : undefined;
    if (node.type === "GetNode") {
      const nameOf = (n: UiNode) => (Array.isArray(n.widgets_values) ? n.widgets_values[0] : undefined);
      const setter = Array.from(scope.nodes.values()).find((n) => n.type === "SetNode" && nameOf(n) === nameOf(node));
      return follow(scope, setter?.inputs?.[0]?.link, depth + 1);
    }
    if (node.type === "SetNode") return follow(scope, node.inputs?.[0]?.link, depth + 1);
    if (subgraphs.has(node.type)) {
      const child = inside(scope, node);
      return follow(child, child.def!.outputs?.[link.slot]?.linkIds?.[0], depth + 1);
    }
    return { ref: [`${scope.prefix}${node.id}`, link.slot], node, scope };
  };

  // A value typed on a subgraph box, which may itself be a field shown on
  // the box around it.
  const instanceValue = (scope: Scope, name: string): unknown => {
    const shown = scope.parent?.instance ? instanceValues(scope.parent.instance, scope.parent.def!).inner.get(`${scope.instance!.id}:${name}`) : undefined;
    return shown ?? instanceValues(scope.instance!, scope.def!).inputs.get(name);
  };

  const add = (scope: Scope, node: UiNode) => {
    const id = `${scope.prefix}${node.id}`;
    if (workflow[id]) return;
    const info = infos[node.type];
    if (!info) throw new Error(`This workflow uses "${node.type}", which isn't installed in this ComfyUI.`);
    const shown = scope.instance ? instanceValues(scope.instance, scope.def!).inner : undefined;
    const fields = fieldValues(node, info, (name) => shown?.get(`${node.id}:${name}`));
    if (fields.unsure) unsure.add(node.title || node.type);
    const made: ComfyNode = { class_type: node.type, inputs: fields.inputs, _meta: { title: node.title || node.type } };
    workflow[id] = made;
    for (const input of node.inputs || []) {
      const brought = follow(scope, input.link);
      if (!brought) continue;
      if ("value" in brought) {
        made.inputs[input.name] = Array.isArray(brought.value) ? { __value__: brought.value } : brought.value;
      } else {
        made.inputs[input.name] = brought.ref;
        add(brought.scope, brought.node);
      }
    }
    // Inputs that take any number of wires are listed as "name.0", so their
    // own name is never there.
    const required = Object.entries(info.input?.required || {});
    if (required.some(([name, spec]) => !(name in made.inputs) && !(isSpec(spec) && String(spec[0]).startsWith("COMFY_AUTOGROW")))) unsure.add(node.title || node.type);
  };

  // Only what leads to an output is kept: the rest never runs, and may be
  // editor-only boxes from node packs the server doesn't know.
  const addOutputs = (scope: Scope) => {
    for (const node of Array.from(scope.nodes.values())) {
      if (node.mode === MUTED || node.mode === BYPASSED) continue;
      if (subgraphs.has(node.type)) addOutputs(inside(scope, node));
      else if (infos[node.type]?.output_node) add(scope, node);
    }
  };
  addOutputs(root);

  if (Object.keys(workflow).length === 0) {
    const missing = classesInWorkflow(graph).filter((c) => !infos[c]);
    throw new Error(
      missing.length > 0
        ? `This workflow uses nodes that aren't installed in this ComfyUI: ${missing.join(", ")}.`
        : "This workflow never saves a picture, so there's nothing to get back from it. Add a Save Image node in ComfyUI."
    );
  }
  return { workflow, unsure: Array.from(unsure) };
};

// After a saved workflow is read again: the mappings the user set that still
// point at a field, so changing it in ComfyUI doesn't undo them.
export const stillFits = (workflow: ComfyWorkflow, nodeId: string, input: string): boolean => {
  const inputs = workflow[nodeId]?.inputs;
  return Boolean(inputs) && input in inputs && !isLink(inputs[input]);
};
