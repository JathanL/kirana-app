import { useState } from "react";

function ItemModal({ mode, barcode, defaultName = "", loose, variants = [], onClose, onSave }) {
  const baseUnit = loose?.unit || "kg";
  const unitOptions =
    baseUnit === "kg" ? ["kg", "g"] : baseUnit === "litre" ? ["litre", "ml"] : [baseUnit];

  const [name, setName] = useState(
    mode === "loose" ? (loose.blank ? "" : loose.name) : defaultName
  );
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState(mode === "manual" ? "1" : "");
  const [unit, setUnit] = useState(baseUnit);
  const [remember, setRemember] = useState(true);

  const priceNum = parseFloat(price);
  const qtyNum = parseFloat(qty);
  const divisor =
    (baseUnit === "kg" && unit === "g") || (baseUnit === "litre" && unit === "ml") ? 1000 : 1;
  const looseTotal =
    !isNaN(priceNum) && !isNaN(qtyNum)
      ? Math.round((priceNum * qtyNum * 100) / divisor) / 100
      : 0;

  const submit = () => {
    const cleanName = name.trim();
    if (!cleanName) { alert("Please enter a name"); return; }
    if (isNaN(priceNum) || priceNum <= 0) { alert("Please enter the price"); return; }

    if (mode === "loose") {
      if (isNaN(qtyNum) || qtyNum <= 0) { alert("Please enter the quantity"); return; }
      onSave({ name: cleanName, rate: priceNum, qty: qtyNum, unit, baseUnit, total: looseTotal });
    } else if (mode === "manual") {
      onSave({
        name: cleanName,
        price: priceNum,
        qty: Math.max(1, parseInt(qty) || 1),
        remember,
      });
    } else {
      onSave({ name: cleanName, price: priceNum });
    }
  };

  const title =
    mode === "loose" ? "Loose item" : mode === "manual" ? "Item without barcode" : "New product";
  const sub =
    mode === "new"
      ? `Barcode ${barcode} is not in the list yet. Enter it once and it loads automatically next time.`
      : mode === "loose"
      ? "Enter the rate and quantity. The total is calculated for you."
      : "For items like matchbox that have no barcode.";
  const nameLabel = mode === "loose" ? "Type / variety (e.g. Sona Masoori)" : "Product name";
  const priceLabel =
    mode === "loose"
      ? `Rate per ${baseUnit} (₹)`
      : mode === "manual"
      ? "Price per piece (₹)"
      : "Price / MRP (₹)";
  const cta =
    mode === "loose" ? `Add ₹${looseTotal} to bill` : mode === "manual" ? "Add to bill" : "Save & add to bill";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">{title}</h3>
        <p className="modal-sub">{sub}</p>

        {mode === "loose" && variants.length > 0 && (
          <>
            <span className="modal-label">Recent</span>
            <div className="chips">
              {variants.map((v, i) => (
                <button
                  key={i}
                  className="chip"
                  onClick={() => { setName(v.name); setPrice(String(v.rate)); }}
                >
                  {v.name} · ₹{v.rate}
                </button>
              ))}
            </div>
          </>
        )}

        <span className="modal-label">{nameLabel}</span>
        <input
          className="modal-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus={!name}
        />

        <span className="modal-label">{priceLabel}</span>
        <input
          className="modal-input"
          type="number"
          step="any"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          autoFocus={!!name}
        />

        {mode === "loose" && (
          <>
            <span className="modal-label">Quantity</span>
            <div className="modal-row">
              <input
                className="modal-input"
                type="number"
                step="any"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
              <select
                className="modal-input"
                style={{ flex: "0 0 90px" }}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              >
                {unitOptions.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
            <div className="modal-total">
              <span>Total</span>
              <span>₹{looseTotal}</span>
            </div>
          </>
        )}

        {mode === "manual" && (
          <>
            <span className="modal-label">Quantity</span>
            <input
              className="modal-input"
              type="number"
              inputMode="numeric"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <label className="modal-check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              Save to my quick list for next time
            </label>
          </>
        )}

        <div className="modal-actions">
          <button className="clear-btn" onClick={onClose}>Cancel</button>
          <button className="generate-btn" onClick={submit}>{cta}</button>
        </div>
      </div>
    </div>
  );
}

export default ItemModal;