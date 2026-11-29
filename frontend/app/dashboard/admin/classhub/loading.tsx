export default function ClassHubLoading() {
  return (
    <div style={{ padding: "1.5rem", maxWidth: "1000px", margin: "0 auto" }}>
      <div style={{ height: 28, width: 180, borderRadius: 8, background: "rgba(148,163,184,0.2)", marginBottom: "1rem" }} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
        <div style={{ height: 160, borderRadius: 16, background: "rgba(148,163,184,0.14)" }} />
        <div style={{ height: 160, borderRadius: 16, background: "rgba(148,163,184,0.14)" }} />
      </div>
    </div>
  );
}
