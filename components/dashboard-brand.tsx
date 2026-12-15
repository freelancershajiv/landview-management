/** Shared, local brand asset. This component does not load account or project data. */
export default function DashboardBrand({ workspace }: { workspace: string }) {
  return <div className="lv8-dashboard-brand">
    <img src="/land-view-logo.svg" alt="" width={36} height={36} />
    <div><strong>LAND VIEW</strong><small>Architects &amp; Engineers · {workspace}</small></div>
  </div>;
}
