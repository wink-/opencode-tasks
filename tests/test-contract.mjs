import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadContract } from "./contract.mjs"
import { extract, parseDeclarations, usedConstructors } from "./tools/extract-contract.mjs"

// Tests the two tools the GUI harness depends on: the allowlist guard (tests/contract.mjs) and
// the extractor that writes the allowlist from OpenCode Desktop's plugin declarations.

// --- the extractor, on a miniature declaration file with the same shapes --------------------------
const FIXTURE = `// OpenCode plugin contract 9.9: TypeScript ambient declarations for Psychoscript JS plugins.
// Generated. Do not edit.

/** A union that wraps onto a second line. */
type FontWeight =
  | "regular"
  | number;
/** An alias with a type parameter and a default. */
type Pair<T = Record<string, number>> = "a" | "b";

interface UiBoxProps {
    /** Identity among siblings across renders. */
    key?: string;
    role?: Role;
    /** Runs on a press. */
    onPress?: UiHandler;
}

interface UiFrameProps {
    key?: string;
    role?: Role;
    direction?: UiDirection;
    onContextMenu?: UiHandler;
}

// Aliases may follow their use.
type Role = "none" | "button";
type UiDirection = "col" | "row" | "box";
// The enumerations a plugin.toml may use.
type StoreScope = "global" | "session";
type Capability = "network" | "process" | "server-write";
type Platform = "windows" | "macos";
type Channel = "local" | "dev";

interface UiTextProps {
    key?: string;
    weight?: FontWeight;
    pair?: Pair;
}

interface UiBadgeProps {
    key?: string;
    text?: string;
    variant?: BadgeVariant;
}

type BadgeVariant = "neutral" | "success" | "danger";

interface UiLibrary {
    box(props: UiBoxProps, children?: (UiNode | string | number | null | undefined | false)[]): UiNode;
    row(props: UiBoxProps, children?: (UiNode | string | number | null | undefined | false)[]): UiNode;
    row(style: UiBoxProps, props?: UiBoxProps, children?: (UiNode | string | number | null | undefined | false)[]): UiNode;
    col(props: UiBoxProps, children?: (UiNode | string | number | null | undefined | false)[]): UiNode;
    frame(props: UiFrameProps, children?: (UiNode | string | number | null | undefined | false)[]): UiNode;
    text(content: string | number, props?: UiTextProps, ...args: (string | number)[]): UiNode;
    button(props: UiButtonProps): UiNode;
    badge(props: UiBadgeProps): UiNode;
}

interface UiButtonProps {
    key?: string;
    text?: string;
    variant?: ButtonVariant;
}

type ButtonVariant = "primary" | "outline";

interface SessionsService {
    /** Known sessions, optionally filtered by server. */
    List(options?: SessionListOptions): Session[];
}

interface SessionListOptions {
    server?: string;
}

interface MenuItemSpecBase {
    /** Its id within the plugin. */
    id: string;
    /** Its label. */
    title: string;
    /** Ascending order. */
    order?: number;
}

interface LabeledSpec {
    label?: string;
}

// Members are inherited from both bases, in order, before the interface's own.
interface SessionPanelMenuItemSpec extends MenuItemSpecBase, LabeledSpec {
    menu: "session.panel";
    opened?: (sessionId: string) => boolean | null | undefined;
    run: (sessionId?: string) => void;
}

interface PanelSpec {
    id: string;
    title: string;
    launcher?: boolean;
    tabTitle?: (sessionId: string) => string;
    render: (view: View, props: PanelProps) => UiNode | null | undefined;
}

interface CommandSpec {
    id: string;
    title: string;
    requiresSession?: boolean;
    slash?: CommandSlash;
}

interface CommandSlash {
    name: string;
}

interface OpenPanelOptions {
    sessionId?: string;
}

interface ServerRequestOptions {
    server?: string;
    timeout?: number;
}

type Tone = "success" | "warning" | "danger";

interface ComposerPillProps {
    sessionId: string;
}

interface ComposerPillView {
    label: string;
    tone?: Tone;
    rows?: ComposerPillRow[];
}

interface ComposerPillRow {
    id: string;
    label: string;
}

interface ComposerPillSpec {
    id: string;
    show: (props: ComposerPillProps) => ComposerPillView | null | undefined;
    run?: (props: ComposerPillProps) => void;
}

interface NotificationSpec {
    id?: string;
    title: string;
    sessionId?: string;
    sound?: boolean;
}

// A type parameter with a default, as the context interfaces have since contract 1.22.
interface McpToolSpec<TArgs = Record<string, any>, TResult = any> {
    name: string;
    description: string;
    inputSchema: Record<string, any>;
    call: (args: TArgs, context: McpCallContext) => TResult;
}

// A type parameter with a constraint: a member typed with it is checked against the constraint.
interface PanelSpecScoped<K extends PanelName = PanelName> {
    at: K;
}

type PanelName = "tasks" | "review";

interface WindowContext<TOptions = Record<string, unknown>> {
    id: string;
    GetService(name: "Sessions"): SessionsService;
    AddPanel(spec: PanelSpec): Contribution;
    AddCommand(spec: CommandSpec): Contribution;
    AddMenuItem(spec: SessionPanelMenuItemSpec): Contribution;
    AddMcpTool<TArgs = Record<string, any>, TResult = any>(spec: McpToolSpec<TArgs, TResult>): Contribution;
    AddComposerPill(spec: ComposerPillSpec): Contribution;
}
`
{
  const options = {
    minimum: ["box", "row"],
    ui: ["frame", "text", "badge"],
    specs: {
      panel: "PanelSpec",
      panelScoped: "PanelSpecScoped",
      command: "CommandSpec",
      slash: "CommandSlash",
      menuItemSessionPanel: "SessionPanelMenuItemSpec",
      mcpTool: "McpToolSpec",
      openPanel: "OpenPanelOptions",
      serverRequest: "ServerRequestOptions",
      composerPill: "ComposerPillSpec",
      composerPillView: "ComposerPillView",
      notification: "NotificationSpec",
    },
  }
  const out = extract(FIXTURE, options)
  assert.equal(out.contract, "9.9")
  assert.equal(out.context, "WindowContext")
  // Each constructor maps to the props interfaces its overloads take.
  // The minimum, and the ones asked for: box, row, frame, text and badge here.
  assert.deepEqual(out.ui, {
    box: ["UiBoxProps"],
    row: ["UiBoxProps"],
    frame: ["UiFrameProps"],
    text: ["UiTextProps"],
    badge: ["UiBadgeProps"],
  })
  assert.deepEqual(out.services, { Sessions: "SessionsService" })
  assert.deepEqual(out.specs, options.specs)
  const frame = out.interfaces.UiFrameProps
  // A member documented across several comment lines is read, and overloads collapse to one name.
  assert.deepEqual(frame.members, ["key", "role", "direction", "onContextMenu"])
  assert.deepEqual(frame.literals.direction, { strings: ["col", "row", "box"], number: false })
  assert.deepEqual(out.interfaces.UiTextProps.literals.weight, { strings: ["regular"], number: true })
  // The alias with a type parameter and a default is read and followed.
  assert.deepEqual(out.interfaces.UiTextProps.literals.pair, { strings: ["a", "b"], number: false })
  // An alias that follows its use is found.
  assert.deepEqual(out.interfaces.UiBadgeProps.literals.variant, { strings: ["neutral", "success", "danger"], number: false })
  // A type parameter with a default does not hide the interface; its bases' members come first.
  assert.deepEqual(out.interfaces.WindowContext.members, ["id", "GetService", "AddPanel", "AddCommand", "AddMenuItem", "AddMcpTool", "AddComposerPill"])
  // A view the plugin hands back, rather than passes in: its tone is a literal union, its icon is not checked here.
  assert.deepEqual(out.interfaces.ComposerPillView.literals.tone, { strings: ["success", "warning", "danger"], number: false })
  assert.deepEqual(out.interfaces.ComposerPillSpec.members, ["id", "show", "run"])
  assert.deepEqual(out.interfaces.NotificationSpec.members, ["id", "title", "sessionId", "sound"])
  assert.deepEqual(out.interfaces.SessionPanelMenuItemSpec.members, ["id", "title", "order", "label", "menu", "opened", "run"])
  assert.deepEqual(out.interfaces.SessionPanelMenuItemSpec.literals.menu, { strings: ["session.panel"], number: false })
  assert.deepEqual(out.interfaces.SessionPanelMenuItemSpec.literals.order, { strings: [], number: true })
  // A member typed with a constrained type parameter takes the constraint's values.
  assert.deepEqual(out.interfaces.PanelSpecScoped.literals.at, { strings: ["tasks", "review"], number: false })
  assert.deepEqual(out.manifest.enums, {
    StoreScope: { strings: ["global", "session"], number: false },
    Capability: { strings: ["network", "process", "server-write"], number: false },
    Platform: { strings: ["windows", "macos"], number: false },
    Channel: { strings: ["local", "dev"], number: false },
  })
  // The manifest enumerations must come from the declarations.
  assert.throws(() => extract(FIXTURE.replace(/^type StoreScope = .*\n/m, ""), options), /has no type StoreScope/)
  assert.throws(() => extract(FIXTURE, { minimum: ["listbox"], ui: [], specs: {} }), /UiLibrary has no listbox\(\)/)
  assert.throws(() => extract(FIXTURE, { ...options, ui: ["scroll"] }), /UiLibrary has no scroll\(\)/)
  assert.throws(() => parseDeclarations("// not the header\ninterface UiBoxProps {\n}\n"), /missing the contract header line/)
  // An interface a spec needs must exist; the declarations of an older release lack this one.
  assert.throws(() => extract(FIXTURE.replace("SessionPanelMenuItemSpec", "OtherMenuItemSpec"), options), /has no interface SessionPanelMenuItemSpec/)
  assert.throws(() => extract(FIXTURE.replace("interface McpToolSpec", "interface ToolSpec"), options), /has no interface McpToolSpec/)
}
{
  // The constructors the GUI scripts call are found from their sources.
  const dir = mkdtempSync(join(tmpdir(), "opencode-tasks-contract-"))
  try {
    writeFileSync(join(dir, "a.js"), 'const a = ui.box({}, []); const b = ui.frame({ direction: "row" }, [])\n')
    writeFileSync(join(dir, "b.js"), 'module.exports = ui.text("x", { size: 11 })\n')
    writeFileSync(join(dir, "c.js"), "ui.divider()\n")
    assert.deepEqual(usedConstructors(dir), ["box", "divider", "frame", "text"])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// --- the guard, against the committed allowlist -------------------------------------------------------
const contract = loadContract()
assert.match(contract.version, /^\d+\.\d+$/)
const props = { direction: "row", key: "tasks-row", onContextMenu() {} }
// A valid props object is returned unchanged, so the guard can sit inline in the mock.
assert.equal(contract.ui("frame", props, "test"), props)
const throws = (re, run) => assert.throws(run, (error) => re.test(error.message))
throws(/gui\/init\.js:251: UiBoxProps has no "onContextMenu"/, () => contract.ui("row", { onContextMenu() {} }, "gui/init.js:251"))
throws(/UiBoxProps has no "direction"/, () => contract.ui("row", { direction: "row" }, "gui/init.js"))
throws(/ui\.frame\.direction must be one of "col", "row", "box", not "sideways"/, () => contract.ui("frame", { direction: "sideways" }, "gui/init.js"))
throws(/ui\.text\.weight must be one of "regular", "medium", "semibold", "bold" or a number, not "heavy"/, () => contract.ui("text", { weight: "heavy" }, "gui/init.js"))
assert.equal(contract.ui("text", { weight: 500, size: 11 }, "gui/init.js").weight, 500)
throws(/ui\.button\.variant must be one of .* not "dangerous"/, () => contract.ui("button", { text: "Accept", variant: "dangerous" }, "gui/panel.js"))
throws(/ui\.badge\.variant must be one of .* not "ok"/, () => contract.ui("badge", { text: "Accepted", variant: "ok" }, "gui/panel.js"))
throws(/UiBadgeProps has no "children"/, () => contract.ui("badge", { text: "x", children: [] }, "gui/panel.js"))
throws(/does not cover ui\.scroll\(\)/, () => contract.ui("scroll", {}, "gui/init.js"))
throws(/WindowContext has no "Nope"/, () => contract.context({}, "gui/init.js").Nope)
assert.equal(typeof contract.context({ AddPanel() {}, AddMcpTool() {} }, "gui/init.js").AddMcpTool, "function")
throws(/ctx\.GetService has no "Nope" service/, () => contract.service("Nope", {}, "gui/init.js"))
throws(/the Sessions service has no "Remove"/, () => contract.service("Sessions", {}, "gui/init.js").Remove)
throws(/the Layout service has no "Teleport"/, () => contract.service("Layout", {}, "gui/init.js").Teleport)
assert.equal(typeof contract.service("Server", { RequestAsync() {}, EncodeUri() {} }, "gui/init.js").EncodeUri, "function")
// The specs this plugin registers.
const panel = { id: "tasks", title: "Tasks", icon: "circle-check", order: 12, launcher: false, tabTitle() {}, render() {} }
assert.equal(contract.spec("panel", panel, "gui/init.js"), panel)
throws(/PanelSpec has no "when"/, () => contract.spec("panel", { ...panel, when() {} }, "gui/init.js"))
const item = { menu: "session.panel", id: "tasks", title: "Tasks", icon: "circle-check", order: 12, opened() {}, detail() {}, run() {} }
assert.equal(contract.spec("menuItemSessionPanel", item, "gui/init.js"), item)
throws(/menuItemSessionPanel\.menu must be one of "session\.panel", not "session\.row"/, () => contract.spec("menuItemSessionPanel", { ...item, menu: "session.row" }, "gui/init.js"))
throws(/SessionPanelMenuItemSpec has no "label"/, () => contract.spec("menuItemSessionPanel", { ...item, label: "x" }, "gui/init.js"))
throws(/menuItemSessionPanel\.order must be a number, not "12"/, () => contract.spec("menuItemSessionPanel", { ...item, order: "12" }, "gui/init.js"))
const tool = { name: "tasks_request", description: "x", inputSchema: { type: "object" }, call() {} }
assert.equal(contract.spec("mcpTool", tool, "gui/init.js"), tool)
throws(/McpToolSpec has no "execute"/, () => contract.spec("mcpTool", { ...tool, execute() {} }, "gui/init.js"))
assert.equal(contract.spec("openPanel", { sessionId: "ses_1" }, "gui/init.js").sessionId, "ses_1")
throws(/OpenPanelOptions has no "server"/, () => contract.spec("openPanel", { sessionId: "ses_1", server: "local" }, "gui/init.js"))
assert.equal(contract.spec("serverRequest", { server: "local", timeout: 20 }, "gui/init.js").server, "local")
throws(/serverRequest\.timeout must be a number, not "20"/, () => contract.spec("serverRequest", { timeout: "20" }, "gui/init.js"))
const command = { id: "toggle", title: "Tasks", requiresSession: true, slash: { name: "tasks" }, run() {} }
assert.equal(contract.spec("command", command, "gui/init.js"), command)
assert.equal(contract.spec("slash", command.slash, "gui/init.js").name, "tasks")
throws(/CommandSlash has no "key"/, () => contract.spec("slash", { name: "tasks", key: "t" }, "gui/init.js"))
throws(/the allowlist does not cover the "nope" spec/, () => contract.spec("nope", {}, "gui/init.js"))
// The composer pill, its view, and the notification.
const pillSpec = { id: "tasks", order: 12, show() {}, run() {} }
assert.equal(contract.spec("composerPill", pillSpec, "gui/init.js"), pillSpec)
throws(/ComposerPillSpec has no "when"/, () => contract.spec("composerPill", { ...pillSpec, when() {} }, "gui/init.js"))
const view = { label: "1 task pending", icon: "circle-check", tone: "warning", title: "Open the Tasks panel: 1 task pending" }
assert.equal(contract.spec("composerPillView", view, "gui/init.js"), view)
throws(/composerPillView\.tone must be one of "success", "warning", "danger", "accent", not "info"/, () => contract.spec("composerPillView", { label: "x", tone: "info" }, "gui/init.js"))
throws(/ComposerPillView has no "text"/, () => contract.spec("composerPillView", { text: "x" }, "gui/init.js"))
const note = { id: "opencode-tasks:ses_1:0123456789abcdef", title: "Tasks need your acceptance", body: "1 task pending in the Tasks panel", sessionId: "ses_1", server: "local" }
assert.equal(contract.spec("notification", note, "gui/init.js"), note)
throws(/notification\.variant must be one of "default", "error", not "info"/, () => contract.spec("notification", { title: "x", variant: "info" }, "gui/init.js"))
throws(/NotificationSpec has no "message"/, () => contract.spec("notification", { title: "x", message: "y" }, "gui/init.js"))
assert.equal(typeof contract.service("Notifications", { Notify() {} }, "gui/init.js").Notify, "function")
throws(/the Notifications service has no "Toast"/, () => contract.service("Notifications", {}, "gui/init.js").Toast)
// The manifest enumerations, and the services and members the plugin relies on.
assert.deepEqual(contract.enums.StoreScope.strings, ["global", "session"])
assert.ok(contract.enums.Capability.strings.includes("server-write"))
assert.equal(contract.has("badge"), true)
assert.equal(contract.has("divider"), true)
assert.equal(contract.has("listbox"), false)
console.log(`contract tests passed (${contract.label})`)
