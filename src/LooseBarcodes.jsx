import { LOOSE_ITEMS } from "./looseItems";

function LooseBarcodes({ onClose }) {
  return (
    <div className="qr-overlay">
      <div style={{ width: "100%", maxWidth: "400px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <h2 style={{ fontSize: "18px", fontWeight: "700" }}>Loose Item Barcodes</h2>
          <button className="clear-btn" style={{ flex: "0 0 auto", padding: "8px 14px" }} onClick={onClose}>← Back</button>
        </div>
        <p style={{ fontSize: "13px", color: "#888", marginBottom: "16px" }}>
          One barcode per category. Paste it on the box. When scanned, the shopkeeper enters the variety, rate and weight.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          {LOOSE_ITEMS.map((item) => (
            <div
              key={item.barcode}
              style={{ background: "white", borderRadius: "10px", padding: "12px", textAlign: "center", boxShadow: "0 1px 4px rgba(0,0,0,0.1)" }}
            >
              <img
                src={`https://barcodeapi.org/api/128/${item.barcode}`}
                alt={item.name}
                style={{ width: "100%", height: "50px", objectFit: "contain" }}
              />
              <p style={{ fontSize: "12px", fontWeight: "600", marginTop: "6px" }}>{item.name}</p>
              <p style={{ fontSize: "10px", color: "#888" }}>{item.barcode}</p>
            </div>
          ))}
        </div>
        <button className="generate-btn" style={{ width: "100%", marginTop: "16px" }} onClick={() => window.print()}>
          🖨️ Print Barcodes
        </button>
      </div>
    </div>
  );
}

export default LooseBarcodes;