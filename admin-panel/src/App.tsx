import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import {
  Activity,
  AppWindow,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock3,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Users,
  X,
} from "lucide-react";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabase = supabaseUrl && publishableKey
  ? createClient(supabaseUrl, publishableKey)
  : null;

type Page = "Overview" | "Applications" | "Licenses" | "Requests" | "Activity" | "Settings";
type AdminProfile = { id: string; display_name: string | null; role: string; created_at: string };
type AppRow = {
  id: string;
  app_code: string;
  app_name: string;
  package_name: string;
  description: string | null;
  is_active: boolean;
  security_mode: "open" | "request" | "private";
};
type LicenseRow = {
  id: string;
  app_code: string;
  device_uuid: string | null;
  username: string | null;
  phone: string | null;
  email: string | null;
  organisation: string | null;
  status: string;
  is_active: boolean;
  deactivate_at: string | null;
  activated_at: string | null;
  last_verified_at: string | null;
  binding_version: number;
};
type RequestRow = {
  id: string;
  app_code: string;
  device_uuid: string;
  username: string;
  phone: string;
  email: string;
  organisation: string;
  note: string | null;
  status: string;
  created_at: string;
};
type LogRow = {
  id: string;
  app_code: string | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
  performed_by: string | null;
};
type Stats = {
  total_applications: number;
  active_applications: number;
  total_licenses: number;
  active_licenses: number;
  expired_licenses: number;
  blocked_licenses: number;
  pending_requests: number;
  registered_devices: number;
};

const nav: { name: Page; icon: typeof LayoutDashboard }[] = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Applications", icon: AppWindow },
  { name: "Licenses", icon: KeyRound },
  { name: "Requests", icon: Users },
  { name: "Activity", icon: Activity },
  { name: "Settings", icon: Settings },
];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function date(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [page, setPage] = useState<Page>("Overview");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [apps, setApps] = useState<AppRow[]>([]);
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [newApp, setNewApp] = useState(false);
  const [newLicense, setNewLicense] = useState(false);
  const [generatedKey, setGeneratedKey] = useState("");

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    void supabase.auth.getSession()
      .then(({ data }) => setSession(data.session))
      .finally(() => setAuthLoading(false));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session || !supabase) setAuthLoading(false);
  }, [session]);

  const invoke = useCallback(async <T,>(functionName: string, body: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to connect.");
    const { data, error } = await supabase.functions.invoke(functionName, { body });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return data?.data as T;
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    setNotice("");
    try {
      if (page === "Overview") {
        const [nextStats, activity] = await Promise.all([
          invoke<Stats>("admin-dashboard-stats"),
          invoke<LogRow[]>("admin-license-logs"),
        ]);
        setStats(nextStats);
        setLogs(activity.slice(0, 8));
      } else if (page === "Applications") {
        setApps(await invoke<AppRow[]>("admin-manage-app", { action: "list" }));
      } else if (page === "Licenses") {
        setLicenses(await invoke<LicenseRow[]>("admin-manage-license", { action: "list" }));
      } else if (page === "Requests") {
        setRequests(await invoke<RequestRow[]>("admin-manage-request", { action: "list" }));
      } else if (page === "Settings") {
        setProfile(await invoke<AdminProfile>("admin-manage-profile", { action: "get" }));
      } else {
        setLogs(await invoke<LogRow[]>("admin-license-logs"));
      }
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
    }
  }, [invoke, page, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredApps = useMemo(() => apps.filter((item) =>
    `${item.app_name} ${item.app_code} ${item.package_name}`.toLowerCase().includes(query.toLowerCase())
  ), [apps, query]);
  const filteredLicenses = useMemo(() => licenses.filter((item) =>
    `${item.app_code} ${item.username ?? ""} ${item.email ?? ""} ${item.device_uuid ?? ""} ${item.status}`.toLowerCase().includes(query.toLowerCase())
  ), [licenses, query]);
  const filteredRequests = useMemo(() => requests.filter((item) =>
    `${item.app_code} ${item.username} ${item.email} ${item.organisation} ${item.status}`.toLowerCase().includes(query.toLowerCase())
  ), [requests, query]);
  const filteredLogs = useMemo(() => logs.filter((item) =>
    `${item.app_code ?? ""} ${item.action} ${item.performed_by ?? ""}`.toLowerCase().includes(query.toLowerCase())
  ), [logs, query]);

  async function signIn(email: string, password: string) {
    if (!supabase) return setNotice("Configure the dashboard's Supabase URL and publishable key first.");
    setBusy(true);
    setNotice("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setNotice(messageOf(error));
    setSession(null);
  }

  async function archiveApplication(item: AppRow) {
    if (!window.confirm(`Archive ${item.app_name}? This disables licensing for the application.`)) return;
    try {
      await invoke("admin-manage-app", { action: "archive", app_code: item.app_code });
      setNotice("Application archived.");
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      setProfile(await invoke<AdminProfile>("admin-manage-profile", {
        action: "update",
        display_name: form.get("display_name"),
      }));
      setNotice("Profile updated.");
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const userEmail = session?.user.email;
    if (!supabase || !userEmail) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("current_password"));
    const newPassword = String(form.get("new_password"));
    setBusy(true);
    try {
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (reauthError) throw reauthError;
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      formElement.reset();
      setNotice("Password updated.");
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function createApplication(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await invoke("admin-manage-app", {
        action: "create",
        app_code: String(form.get("app_code")).trim().toUpperCase(),
        app_name: String(form.get("app_name")).trim(),
        package_name: String(form.get("package_name")).trim(),
        security_mode: form.get("security_mode"),
        description: form.get("description"),
      });
      setNewApp(false);
      setNotice("Application created.");
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function changeApp(item: AppRow, update: Partial<AppRow>) {
    try {
      await invoke("admin-manage-app", {
        action: "update",
        app_code: item.app_code,
        app_name: item.app_name,
        package_name: item.package_name,
        description: item.description ?? "",
        is_active: update.is_active ?? item.is_active,
        security_mode: update.security_mode ?? item.security_mode,
      });
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function createLicense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const noExpiry = form.get("no_expiry") === "on";
      const expiryInput = String(form.get("deactivate_at") ?? "");
      if (!noExpiry && !expiryInput) throw new Error("Select an expiry date or choose no expiry.");
      const result = await invoke<{ license_key: string }>("admin-manage-license", {
        action: "create",
        app_code: form.get("app_code"),
        username: form.get("username"),
        phone: form.get("phone"),
        email: form.get("email"),
        organisation: form.get("organisation"),
        no_expiry: noExpiry,
        deactivate_at: noExpiry ? null : new Date(expiryInput).toISOString(),
      });
      setGeneratedKey(result.license_key);
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function licenseAction(item: LicenseRow, action: string) {
    try {
      await invoke("admin-manage-license", { action, license_id: item.id });
      setNotice(`License ${action}d.`);
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function resetBinding(item: LicenseRow) {
    if (!window.confirm(`Reset this license binding? This invalidates device ${item.device_uuid ?? ""} and requires activation again.`)) return;
    try {
      await invoke("admin-reset-device-binding", { license_id: item.id });
      setNotice("Device binding reset.");
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  async function review(item: RequestRow, action: "approve" | "deny") {
    try {
      await invoke("admin-manage-request", { action, request_id: item.id });
      setNotice(`Request ${action}d.`);
      await load();
    } catch (error) {
      setNotice(messageOf(error));
    }
  }

  if (authLoading) return <div className="screen-center"><LoaderCircle className="spin" /></div>;
  if (!session) return <Login onSubmit={signIn} busy={busy} notice={notice} configured={Boolean(supabase)} />;

  const countCards = [
    { label: "Total applications", value: stats?.total_applications, icon: AppWindow, tone: "violet" },
    { label: "Active licenses", value: stats?.active_licenses, icon: ShieldCheck, tone: "green" },
    { label: "Pending requests", value: stats?.pending_requests, icon: Clock3, tone: "amber" },
    { label: "Registered devices", value: stats?.registered_devices, icon: Smartphone, tone: "blue" },
  ];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><ShieldCheck size={19} /></div><div><b>TAT LICENSE</b><small>CONTROL CENTER</small></div></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>{nav.map(({ name, icon: Icon }) => (
          <button key={name} className={`nav-item ${page === name ? "selected" : ""}`} onClick={() => { setPage(name); setQuery(""); }}>
            <Icon size={17} /><span>{name}</span>{name === "Requests" && stats?.pending_requests ? <i>{stats.pending_requests}</i> : null}
          </button>
        ))}</nav>
        <div className="sidebar-bottom">
          <div className="secure-label"><span className="live-dot" /> Secure connection</div>
          <button className="user-button" onClick={() => void signOut()} title="Sign out"><div className="avatar">{session.user.email?.[0]?.toUpperCase() ?? "A"}</div><span className="user-email">{session.user.email}</span><LogOut size={16} /></button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div><div className="breadcrumb">License management <span>/</span> <b>{page}</b></div><h1>{page}</h1></div>
          <div className="top-actions">
            <label className="search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search..." aria-label="Search current page" /><kbd>⌘ K</kbd></label>
            <button className="icon-button" onClick={() => void load()} aria-label="Refresh"><Activity size={17} /></button>
          </div>
        </header>
        {notice && <div className={`notice ${notice.toLowerCase().includes("created") || notice.toLowerCase().includes("approved") ? "success" : ""}`} role="status"><CircleAlert size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {busy && <div className="loading-line" />}

        {page === "Overview" && <section className="content">
          <div className="welcome-row"><div><p className="eyebrow">OVERVIEW</p><h2>License operations</h2><p className="muted">A live view of applications, access, and device activity.</p></div><button className="button primary" onClick={() => { setPage("Applications"); setNewApp(true); }}><Plus size={16} /> Add application</button></div>
          <div className="stats-grid">{countCards.map(({ label, value, icon: Icon, tone }) => <article className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={18} /></div><div className="stat-label">{label}</div><strong>{value ?? "—"}</strong><div className="stat-foot"><span className="live-dot" /> Updated just now</div></article>)}</div>
          <div className="overview-lower">
            <article className="panel"><div className="panel-heading"><div><h3>License health</h3><p>Current access status summary</p></div><button className="text-button" onClick={() => setPage("Licenses")}>All licenses <ArrowUpRight size={14} /></button></div>
              <div className="health-row"><span><i className="health-dot active" />Active</span><b>{stats?.active_licenses ?? "—"}</b></div>
              <div className="health-row"><span><i className="health-dot expired" />Expired</span><b>{stats?.expired_licenses ?? "—"}</b></div>
              <div className="health-row"><span><i className="health-dot blocked" />Blocked</span><b>{stats?.blocked_licenses ?? "—"}</b></div>
              <div className="health-row"><span><i className="health-dot pending" />Applications active</span><b>{stats?.active_applications ?? "—"}</b></div>
            </article>
            <article className="panel"><div className="panel-heading"><div><h3>Recent activity</h3><p>Latest administrator and license events</p></div><button className="text-button" onClick={() => setPage("Activity")}>View log <ArrowUpRight size={14} /></button></div>
              {logs.slice(0, 5).map((item) => <div className="activity-item" key={item.id}><div className="activity-icon"><Activity size={15} /></div><div><b>{item.action.replaceAll("_", " ")}</b><small>{item.app_code ?? "System"} · {date(item.created_at)}</small></div><CheckCircle2 size={15} className="activity-check" /></div>)}
              {!logs.length && <Empty text="No activity recorded yet." />}
            </article>
          </div>
        </section>}

        {page === "Settings" && <section className="content">
          <div className="section-heading"><div><h2>Settings</h2><p>Administrator profile, account security, and dashboard configuration.</p></div></div>
          <div className="settings-grid">
            <article className="panel settings-panel"><div className="panel-heading"><div><h3>Administrator profile</h3><p>Profile details for the signed-in account.</p></div></div>
              <form className="settings-form" onSubmit={(event) => void saveProfile(event)}>
                <Field label="Email"><input value={session.user.email ?? ""} readOnly /></Field>
                <Field label="Display name"><input key={profile?.display_name ?? "empty-profile"} name="display_name" maxLength={120} defaultValue={profile?.display_name ?? ""} /></Field>
                <Field label="Role"><input value={profile?.role ?? "—"} readOnly /></Field>
                <button className="button primary">Save profile</button>
              </form>
            </article>
            <article className="panel settings-panel"><div className="panel-heading"><div><h3>Account security</h3><p>Change your password after re-authenticating.</p></div></div>
              <form className="settings-form" onSubmit={(event) => void changePassword(event)}>
                <Field label="Current password"><input name="current_password" type="password" autoComplete="current-password" required /></Field>
                <Field label="New password"><input name="new_password" type="password" autoComplete="new-password" minLength={8} required /></Field>
                <button className="button primary" disabled={busy}>Update password</button>
              </form>
              <div className="security-note"><ShieldCheck size={16} /><span>Supabase Auth session; administrator authorization is checked server-side. Service-role credentials are never sent to this dashboard.</span></div>
            </article>
            <article className="panel settings-panel"><div className="panel-heading"><div><h3>Dashboard configuration</h3><p>Static dashboard environment configuration.</p></div></div>
              <div className="health-row"><span>Supabase URL</span><b>{supabaseUrl ? "Configured" : "Missing"}</b></div>
              <div className="health-row"><span>Publishable key</span><b>{publishableKey ? "Configured" : "Missing"}</b></div>
              <div className="health-row"><span>Hosting</span><b>GitHub Pages workflow</b></div>
            </article>
          </div>
        </section>}

        {page === "Applications" && <section className="content">
          <div className="section-heading"><div><h2>Applications</h2><p>Control app availability and centrally applied licensing modes.</p></div><button className="button primary" onClick={() => setNewApp(true)}><Plus size={16} /> Add application</button></div>
          <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Application</th><th>App code</th><th>Security mode</th><th>Status</th><th /></tr></thead><tbody>
            {filteredApps.map((item) => <tr key={item.id}><td><b>{item.app_name}</b><small>{item.package_name}</small></td><td><code>{item.app_code}</code></td><td><label className="select-wrap"><select value={item.security_mode} onChange={(event) => void changeApp(item, { security_mode: event.target.value as AppRow["security_mode"] })}><option value="open">OPEN</option><option value="request">REQUEST</option><option value="private">PRIVATE</option></select><ChevronDown size={13} /></label></td><td><button className={`status-pill ${item.is_active ? "status-active" : "status-inactive"}`} onClick={() => void changeApp(item, { is_active: !item.is_active })}><i />{item.is_active ? "Active" : "Disabled"}</button></td><td><button className="small-action" onClick={() => void navigator.clipboard.writeText(item.app_code)}>Copy code</button>{item.is_active && <button className="small-action danger-text" onClick={() => void archiveApplication(item)}>Archive</button>}</td></tr>)}
          </tbody></table>{!filteredApps.length && <Empty text="No matching applications." />}</div></div>
        </section>}

        {page === "Licenses" && <section className="content">
          <div className="section-heading"><div><h2>Licenses</h2><p>Manage activations, user assignments, and expiry.</p></div><button className="button primary" onClick={() => setNewLicense(true)}><Plus size={16} /> Create private key</button></div>
          <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>License / user</th><th>Application</th><th>Status</th><th>Expires</th><th>Last verified</th><th /></tr></thead><tbody>
            {filteredLicenses.map((item) => <tr key={item.id}><td><b>{item.username || "Unassigned"}</b><small>{item.email || item.device_uuid || item.id.slice(0, 8)}</small></td><td><code>{item.app_code}</code></td><td><span className={`status-pill ${item.status === "APPROVED" && item.is_active ? "status-active" : item.status === "NOT_USED" ? "status-pending" : "status-inactive"}`}><i />{item.status.replaceAll("_", " ")}</span></td><td>{item.deactivate_at ? date(item.deactivate_at) : "Never"}</td><td>{date(item.last_verified_at)}</td><td>{item.status !== "NOT_USED" && <button className="small-action" onClick={() => void licenseAction(item, item.is_active ? "deactivate" : "activate")}>{item.is_active ? "Deactivate" : "Activate"}</button>}{item.status === "NOT_USED" && <span className="small-muted">Awaiting activation</span>}{item.device_uuid && <button className="small-action" onClick={() => void resetBinding(item)}>Reset binding</button>}{item.status !== "REVOKED" && <button className="small-action danger-text" onClick={() => void licenseAction(item, "revoke")}>Revoke</button>}</td></tr>)}
          </tbody></table>{!filteredLicenses.length && <Empty text="No matching licenses." />}</div></div>
        </section>}

        {page === "Requests" && <section className="content">
          <div className="section-heading"><div><h2>License requests</h2><p>Review and decide access requests from users.</p></div><div className="count-badge"><Clock3 size={15} />{requests.filter((item) => item.status === "PENDING").length} pending</div></div>
          <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Application / device</th><th>Organisation</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead><tbody>
            {filteredRequests.map((item) => <tr key={item.id}><td><b>{item.username}</b><small>{item.email} · {item.phone}</small></td><td><code>{item.app_code}</code><small>{item.device_uuid}</small></td><td>{item.organisation}{item.note && <small>{item.note}</small>}</td><td>{date(item.created_at)}</td><td><span className={`status-pill ${item.status === "PENDING" ? "status-pending" : item.status === "APPROVED" ? "status-active" : "status-inactive"}`}><i />{item.status}</span></td><td>{item.status === "PENDING" && <><button className="approve-button" onClick={() => void review(item, "approve")}><Check size={14} /> Approve</button><button className="small-action danger-text" onClick={() => void review(item, "deny")}>Deny</button></>}</td></tr>)}
          </tbody></table>{!filteredRequests.length && <Empty text="No matching license requests." />}</div></div>
        </section>}

        {page === "Activity" && <section className="content">
          <div className="section-heading"><div><h2>Audit activity</h2><p>Administrative changes and licensing events.</p></div><span className="count-badge"><Activity size={15} />{logs.length} events</span></div>
          <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Action</th><th>Application</th><th>Administrator</th><th>Details</th><th>Date</th></tr></thead><tbody>
            {filteredLogs.map((item) => <tr key={item.id}><td><b>{item.action.replaceAll("_", " ")}</b></td><td>{item.app_code ?? "System"}</td><td><code>{item.performed_by?.slice(0, 8) ?? "System"}</code></td><td>{JSON.stringify(item.details)}</td><td>{date(item.created_at)}</td></tr>)}
          </tbody></table>{!filteredLogs.length && <Empty text="No matching audit events." />}</div></div>
        </section>}
      </main>

      {newApp && <Modal title="Add application" onClose={() => setNewApp(false)}><form className="form-grid" onSubmit={(event) => void createApplication(event)}>
        <Field label="Application name"><input name="app_name" required maxLength={160} /></Field>
        <Field label="App code"><input name="app_code" required maxLength={64} placeholder="TAT_REELS" /></Field>
        <Field label="Package name"><input name="package_name" required maxLength={255} placeholder="com.example.app" /></Field>
        <Field label="Security mode"><select name="security_mode"><option value="open">OPEN</option><option value="request">REQUEST</option><option value="private">PRIVATE</option></select></Field>
        <Field label="Description"><textarea name="description" rows={3} /></Field>
        <button className="button primary form-submit"><Plus size={15} /> Create application</button>
      </form></Modal>}

      {newLicense && <Modal title="Create private license" onClose={() => { setNewLicense(false); setGeneratedKey(""); }}>
        {generatedKey ? <div className="key-result"><div className="success-icon"><CheckCircle2 /></div><h3>Key created</h3><p>This key is shown once. Copy and deliver it securely.</p><code>{generatedKey}</code><button className="button primary" onClick={() => void navigator.clipboard.writeText(generatedKey)}>Copy license key</button><small>The database stores only the key hash.</small></div> :
          <form className="form-grid" onSubmit={(event) => void createLicense(event)}>
            <Field label="Application"><select name="app_code" required defaultValue=""><option value="" disabled>Select application</option>{apps.filter((item) => item.security_mode === "private").map((item) => <option key={item.app_code} value={item.app_code}>{item.app_name} · {item.app_code}</option>)}</select></Field>
            <Field label="Username"><input name="username" maxLength={160} /></Field><Field label="Phone"><input name="phone" maxLength={64} /></Field>
            <Field label="Email"><input name="email" type="email" maxLength={254} /></Field><Field label="Organisation"><input name="organisation" maxLength={200} /></Field>
            <Field label="Expiry"><input name="deactivate_at" type="datetime-local" /></Field>
            <label className="checkbox-field"><input type="checkbox" name="no_expiry" defaultChecked /> No expiry</label>
            <button className="button primary form-submit"><KeyRound size={15} /> Generate one-time key</button>
          </form>}
      </Modal>}
    </div>
  );
}

function Login({ onSubmit, busy, notice, configured }: {
  onSubmit: (email: string, password: string) => Promise<void>;
  busy: boolean;
  notice: string;
  configured: boolean;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return <div className="login-screen"><div className="login-card"><div className="brand login-brand"><div className="brand-mark"><ShieldCheck size={20} /></div><div><b>TAT LICENSE</b><small>CONTROL CENTER</small></div></div>
    <p className="eyebrow">ADMIN ACCESS</p><h1>Welcome back</h1><p className="muted">Sign in to manage your applications and licenses.</p>
    {!configured && <div className="notice"><CircleAlert size={16} />Dashboard environment variables are not configured.</div>}
    {notice && <div className="notice"><CircleAlert size={16} />{notice}</div>}
    <form onSubmit={(event) => { event.preventDefault(); void onSubmit(email, password); }}>
      <Field label="Email"><input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
      <button className="button primary login-submit" disabled={busy || !configured}>{busy ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />} Sign in securely</button>
    </form><div className="login-foot"><ShieldCheck size={14} />Secured by Supabase Auth</div>
  </div></div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={17} /></button></div>{children}</div></div>;
}

function Empty({ text }: { text: string }) {
  return <div className="empty"><ShieldCheck size={20} /><span>{text}</span></div>;
}

export default App;
