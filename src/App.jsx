import { useState, useEffect, useRef } from "react";
import Scanner from "./Scanner";
import Login from "./Login";
import Bill from "./Bill";
import ItemModal from "./ItemModal";
import LooseBarcodes from "./LooseBarcodes";
import { LOOSE_ITEMS } from "./looseItems";
import { shopEmail } from "./auth";
import { supabase } from "./supabase";
import "./App.css";

const manualCode = (name) => "MANUAL_" + name.trim().toLowerCase().replace(/\s+/g, "_");

const parseTime = (ts) =>
  new Date(ts.endsWith("Z") || ts.includes("+") ? ts : ts + "Z");

/* Free open barcode databases: food, beauty/hygiene, and general products */
const LOOKUP_SOURCES = [
  "https://world.openfoodfacts.org",
  "https://world.openbeautyfacts.org",
  "https://world.openproductsfacts.org",
];

const lookupName = async (barcode) => {
  const results = await Promise.all(
    LOOKUP_SOURCES.map(async (base) => {
      try {
        const res = await fetch(`${base}/api/v0/product/${barcode}.json`);
        const data = await res.json();
        if (data.status !== 1 || !data.product) return "";
        const p = data.product;
        let name = (p.product_name || "").trim();
        if (!name) return "";
        const brand = (p.brands || "").split(",")[0].trim();
        const qty = (p.quantity || "").trim();
        if (brand && !name.toLowerCase().includes(brand.toLowerCase())) {
          name = `${brand} ${name}`;
        }
        if (qty && !name.toLowerCase().includes(qty.toLowerCase())) {
          name = `${name} ${qty}`;
        }
        return name;
      } catch {
        return "";
      }
    })
  );
  return results.find(Boolean) || "";
};

function App() {
  const [authReady, setAuthReady] = useState(false);
  const [shop, setShop] = useState(null);
  const [activeTab, setActiveTab] = useState("billing");
  const [billItems, setBillItems] = useState([]);
  const [showScanner, setShowScanner] = useState(false);
  const [looking, setLooking] = useState(false);
  const [modal, setModal] = useState(null);
  const [quickItems, setQuickItems] = useState([]);
  const [productList, setProductList] = useState([]);
  const [showBill, setShowBill] = useState(false);
  const [showLooseBarcodes, setShowLooseBarcodes] = useState(false);
  const [lastBillItems, setLastBillItems] = useState([]);
  const [lastTotal, setLastTotal] = useState(0);
  const [editingItem, setEditingItem] = useState(null);
  const [editPrice, setEditPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [wrongPassword, setWrongPassword] = useState(false);
  const [todayBills, setTodayBills] = useState([]);
  const [adminBarcode, setAdminBarcode] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminPrice, setAdminPrice] = useState("");
  const scanLock = useRef(false);

  /* ---------- login session ---------- */
  useEffect(() => {
    // Older versions saved the whole shop record (including the password) here. Remove it.
    localStorage.removeItem("kirana-shop");

    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const { data: shopRow } = await supabase
          .from("shops").select("*")
          .eq("id", data.session.user.id)
          .maybeSingle();
        if (active && shopRow) setShop(shopRow);
      }
      if (active) setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setShop(null);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (shop) loadQuickItems();
  }, [shop]);

  const handleLogin = (shopData) => {
    setShop(shopData);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setShop(null);
    setBillItems([]);
  };

  /* ---------- bill helpers ---------- */
  const addItemToBill = (barcode, name, price, qty = 1) => {
    setBillItems((prev) => {
      const existing = prev.find((i) => i.barcode === barcode);
      if (existing) {
        return prev.map((i) =>
          i.barcode === barcode ? { ...i, qty: i.qty + qty } : i
        );
      }
      return [...prev, { barcode, name, price, qty }];
    });
  };

  const changeQty = (barcode, delta) => {
    setBillItems((prev) =>
      prev.map((i) =>
        i.barcode === barcode ? { ...i, qty: Math.max(1, i.qty + delta) } : i
      )
    );
  };

  const removeItem = (barcode) => {
    setBillItems((prev) => prev.filter((i) => i.barcode !== barcode));
  };

  /* Change a price on the bill. If saveForShop is true, it is also saved as
     this shop's own price, so it loads that way on the next scan. */
  const applyPrice = async (item, saveForShop) => {
    const newPrice = parseFloat(editPrice);
    setEditingItem(null);
    if (isNaN(newPrice) || newPrice <= 0) return;

    setBillItems((prev) =>
      prev.map((i) => (i.barcode === item.barcode ? { ...i, price: newPrice } : i))
    );

    if (saveForShop) {
      const { error } = await supabase
        .from("products")
        .upsert(
          [{ barcode: item.barcode, name: item.name, price: newPrice, shop_id: shop.id }],
          { onConflict: "shop_id,barcode" }
        );
      if (error) {
        alert("Price changed on this bill, but could not be saved: " + error.message);
      } else {
        loadQuickItems();
      }
    }
  };

  const total =
    Math.round(billItems.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100;

  /* ---------- scanning ---------- */
  const handleScan = async (barcode) => {
    if (scanLock.current) return;
    scanLock.current = true;
    setTimeout(() => { scanLock.current = false; }, 1500);
    setShowScanner(false);

    // 1. Loose category barcode (rice, sugar, dal ...)
    const loose = LOOSE_ITEMS.find((l) => l.barcode === barcode);
    if (loose) {
      setModal({ mode: "loose", loose });
      return;
    }

    setLooking(true);
    try {
      // 2. This shop's own saved products (including its own edited prices)
      const own = await supabase
        .from("products").select("*")
        .eq("barcode", barcode).eq("shop_id", shop.id)
        .maybeSingle();
      if (own.error) throw own.error;
      if (own.data) {
        addItemToBill(barcode, own.data.name, own.data.price);
        return;
      }

      // 3. Shared master database
      const master = await supabase
        .from("master_products").select("*")
        .eq("barcode", barcode)
        .maybeSingle();
      if (master.error) throw master.error;
      if (master.data) {
        if (master.data.is_loose) {
          setModal({
            mode: "loose",
            loose: { barcode, name: master.data.name, unit: master.data.unit || "kg" },
          });
        } else {
          addItemToBill(barcode, master.data.name, master.data.price);
        }
        return;
      }

      // 4. Unknown: suggest a name from the open databases, then ask once
      const suggested = await lookupName(barcode);
      setModal({ mode: "new", barcode, name: suggested });
    } catch (err) {
      alert("Could not reach the server: " + err.message);
    } finally {
      setLooking(false);
    }
  };

  /* ---------- modal save handlers ---------- */
  const saveNewProduct = async ({ name, price }) => {
    const barcode = modal.barcode;
    setModal(null);
    addItemToBill(barcode, name, price);
    // Insert only: shops can add new barcodes but cannot overwrite existing shared prices.
    // Error 23505 just means another shop added the same barcode a moment ago.
    const { error } = await supabase
      .from("master_products")
      .insert([{ barcode, name, price, is_loose: false }]);
    if (error && error.code !== "23505") {
      alert("Added to the bill, but could not save for next time: " + error.message);
    }
  };

  const variantsKey = (barcode) => `kq-variants-${shop.id}-${barcode}`;
  const loadVariants = (barcode) => {
    try {
      return JSON.parse(localStorage.getItem(variantsKey(barcode))) || [];
    } catch {
      return [];
    }
  };

  const saveLoose = ({ name, rate, qty, unit, baseUnit, total: lineTotal }) => {
    const barcode = modal.loose.barcode;
    const list = loadVariants(barcode).filter(
      (v) => !(v.name === name && v.rate === rate)
    );
    list.unshift({ name, rate });
    localStorage.setItem(variantsKey(barcode), JSON.stringify(list.slice(0, 6)));

    setBillItems((prev) => [
      ...prev,
      {
        barcode: `${barcode}_${Date.now()}`,
        name: `${name} ${qty} ${unit} (₹${rate}/${baseUnit})`,
        price: lineTotal,
        qty: 1,
        isLoose: true,
      },
    ]);
    setModal(null);
  };

  const saveManual = async ({ name, price, qty, remember }) => {
    const barcode = manualCode(name);
    setModal(null);
    addItemToBill(barcode, name, price, qty);
    if (remember) {
      const { error } = await supabase
        .from("products")
        .upsert([{ barcode, name, price, shop_id: shop.id }], { onConflict: "shop_id,barcode" });
      if (error) alert("Added to the bill, but could not save to quick list: " + error.message);
      else loadQuickItems();
    }
  };

  const loadQuickItems = async () => {
    if (!shop) return;
    const { data } = await supabase
      .from("products").select("*")
      .eq("shop_id", shop.id)
      .like("barcode", "MANUAL%")
      .order("name");
    setQuickItems(data || []);
  };

  /* ---------- saving the bill ---------- */
  const saveBill = async (paymentType) => {
    if (billItems.length === 0 || saving) return;
    setSaving(true);
    const { error } = await supabase.from("bills").insert([{
      total,
      subtotal: total,
      gst: 0,
      items: billItems,
      shop_id: shop.id,
      payment_type: paymentType,
    }]);
    setSaving(false);
    if (error) { alert("Error saving bill: " + error.message); return; }
    setLastBillItems([...billItems]);
    setLastTotal(total);
    setBillItems([]);
    setShowBill(true);
  };

  /* ---------- sales (loaded from database) ---------- */
  const loadTodaySales = async () => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { data, error } = await supabase
      .from("bills").select("*")
      .eq("shop_id", shop.id)
      .gte("created_at", start.toISOString())
      .order("created_at", { ascending: false });
    if (error) { alert("Could not load sales: " + error.message); return; }
    setTodayBills(data || []);
  };

  /* The Sales tab asks for the login password again; it is checked by the server. */
  const checkPassword = async () => {
    if (!passwordInput) return;
    const { error } = await supabase.auth.signInWithPassword({
      email: shopEmail(shop.phone),
      password: passwordInput,
    });
    if (error) {
      setWrongPassword(true);
      return;
    }
    setWrongPassword(false);
    setPasswordInput("");
    setShowSummary(true);
    loadTodaySales();
  };

  const todayTotal = todayBills.reduce((s, b) => s + Number(b.total), 0);
  const onlineTotal = todayBills
    .filter((b) => b.payment_type === "online")
    .reduce((s, b) => s + Number(b.total), 0);
  const cashTotal = todayTotal - onlineTotal;

  /* ---------- admin ---------- */
  const loadProducts = async () => {
    const { data } = await supabase
      .from("products").select("*")
      .eq("shop_id", shop.id).order("name");
    setProductList(data || []);
  };

  const addProduct = async () => {
    const name = adminName.trim();
    const price = parseFloat(adminPrice);
    if (!name || isNaN(price)) { alert("Please enter the name and price"); return; }
    const barcode = adminBarcode.trim() || manualCode(name);
    const { error } = await supabase
      .from("products")
      .upsert([{ barcode, name, price, shop_id: shop.id }], { onConflict: "shop_id,barcode" });
    if (error) { alert("Error: " + error.message); return; }
    setAdminBarcode(""); setAdminName(""); setAdminPrice("");
    loadProducts();
    loadQuickItems();
  };

  const deleteProduct = async (id) => {
    await supabase.from("products").delete().eq("id", id);
    loadProducts();
    loadQuickItems();
  };

  /* ---------- screens ---------- */
  if (!authReady) {
    return (
      <div className="app">
        <p className="placeholder-text" style={{ margin: "40px 20px" }}>Loading…</p>
      </div>
    );
  }

  if (!shop) return <Login onLogin={handleLogin} />;

  if (showLooseBarcodes) {
    return <LooseBarcodes onClose={() => setShowLooseBarcodes(false)} />;
  }

  if (showBill) {
    return (
      <Bill shop={shop} items={lastBillItems} total={lastTotal} onClose={() => setShowBill(false)} />
    );
  }

  return (
    <div className="app">
      {looking && <div className="toast">Looking up product…</div>}

      <div className="header">
        <div>
          <h1>🛒 {shop.shop_name}</h1>
          <p className="header-date">{shop.address}</p>
        </div>
        <button className="logout-btn" onClick={handleLogout}>Logout</button>
      </div>

      <div className="tabs">
        <button className={activeTab === "billing" ? "tab active" : "tab"} onClick={() => setActiveTab("billing")}>🧾 Bill</button>
        <button
          className={activeTab === "summary" ? "tab active" : "tab"}
          onClick={() => { setActiveTab("summary"); setShowSummary(false); setPasswordInput(""); setWrongPassword(false); }}
        >📊 Sales</button>
        <button
          className={activeTab === "admin" ? "tab active" : "tab"}
          onClick={() => { setActiveTab("admin"); loadProducts(); }}
        >⚙️ Admin</button>
      </div>

      <div className="content">
        {/* ---------------- BILL TAB ---------------- */}
        {activeTab === "billing" && (
          <div>
            {showScanner && <Scanner onScan={handleScan} />}
            <button className="scan-btn" onClick={() => setShowScanner(!showScanner)}>
              {showScanner ? "✕ Close Scanner" : "📷 Scan Barcode"}
            </button>

            <button className="outline-btn" onClick={() => setModal({ mode: "manual" })}>
              ➕ Item without barcode
            </button>

            {quickItems.length > 0 && (
              <div className="quick-wrap">
                <p className="quick-title">Quick items</p>
                <div className="chips">
                  {quickItems.map((q) => (
                    <button
                      key={q.id}
                      className="chip"
                      onClick={() => addItemToBill(q.barcode, q.name, q.price)}
                    >
                      {q.name} · ₹{q.price}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {billItems.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">🛍️</div>
                <p className="empty-title">No items yet</p>
                <p className="empty-sub">Scan a barcode to add items to the bill</p>
              </div>
            ) : (
              <div className="bill-list">
                {billItems.map((item) => (
                  <div className="bill-item" key={item.barcode}>
                    <div className="item-info">
                      <p className="item-name">{item.name}</p>
                      {!item.isLoose &&
                        (editingItem === item.barcode ? (
                          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", marginTop: "4px" }}>
                            <span style={{ fontSize: "12px" }}>₹</span>
                            <input
                              type="number"
                              value={editPrice}
                              onChange={(e) => setEditPrice(e.target.value)}
                              style={{ width: "70px", padding: "3px 6px", border: "1px solid #1a472a", borderRadius: "6px", fontSize: "13px", color: "#222" }}
                              autoFocus
                            />
                            <button
                              onClick={() => applyPrice(item, false)}
                              style={{ background: "#1a472a", color: "white", border: "none", borderRadius: "6px", padding: "4px 8px", fontSize: "12px", cursor: "pointer" }}
                            >✓ Bill only</button>
                            <button
                              onClick={() => applyPrice(item, true)}
                              style={{ background: "white", color: "#1a472a", border: "1.5px solid #1a472a", borderRadius: "6px", padding: "3px 8px", fontSize: "12px", cursor: "pointer" }}
                            >💾 Save</button>
                            <button
                              onClick={() => setEditingItem(null)}
                              style={{ background: "#eee", border: "none", borderRadius: "6px", padding: "4px 8px", fontSize: "12px", cursor: "pointer" }}
                            >✕</button>
                          </div>
                        ) : (
                          <p
                            className="item-price"
                            style={{ cursor: "pointer" }}
                            onClick={() => { setEditingItem(item.barcode); setEditPrice(String(item.price)); }}
                          >
                            ₹{item.price} × {item.qty}{" "}
                            <span style={{ color: "#1a472a", fontSize: "11px" }}>✏️ edit</span>
                          </p>
                        ))}
                    </div>
                    {!item.isLoose && (
                      <div className="qty-ctrl">
                        <button onClick={() => changeQty(item.barcode, -1)}>−</button>
                        <span>{item.qty}</span>
                        <button onClick={() => changeQty(item.barcode, 1)}>+</button>
                      </div>
                    )}
                    <div className="item-total">₹{Math.round(item.price * item.qty * 100) / 100}</div>
                    <button className="remove-btn" onClick={() => removeItem(item.barcode)}>×</button>
                  </div>
                ))}

                <div className="bill-footer">
                  <div className="bill-total-row">
                    <span>Total Amount</span>
                    <span className="big-total">₹{total}</span>
                  </div>
                  <p style={{ fontSize: "13px", color: "#888", marginBottom: "10px", textAlign: "center" }}>
                    How is the customer paying?
                  </p>
                  <div className="action-row">
                    <button className="pay-cash-btn" disabled={saving} onClick={() => saveBill("cash")}>💵 Cash</button>
                    <button className="pay-online-btn" disabled={saving} onClick={() => saveBill("online")}>📱 Online</button>
                  </div>
                  <button
                    className="clear-btn"
                    style={{ width: "100%", marginTop: "10px" }}
                    onClick={() => setBillItems([])}
                  >Clear Bill</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ---------------- SALES TAB ---------------- */}
        {activeTab === "summary" && (
          <div>
            {!showSummary ? (
              <div className="password-box">
                <div className="lock-icon">🔒</div>
                <p className="lock-title">Owner Access Only</p>
                <p className="lock-sub">Enter your shop password to view sales</p>
                <input
                  type="password"
                  placeholder="Enter password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && checkPassword()}
                  className="password-input"
                />
                {wrongPassword && <p className="wrong-pass">Wrong password!</p>}
                <button className="generate-btn" onClick={checkPassword}>View Sales →</button>
              </div>
            ) : (
              <div>
                <div className="summary-total">
                  <p className="summary-label">Total collected today</p>
                  <p className="summary-amount">₹{Math.round(todayTotal * 100) / 100}</p>
                  <p className="summary-bills">{todayBills.length} bills generated</p>
                  <div className="payment-split">
                    <div className="split-item">
                      <span className="split-icon">💵</span>
                      <span className="split-label">Cash</span>
                      <span className="split-amt">₹{Math.round(cashTotal * 100) / 100}</span>
                    </div>
                    <div className="split-divider"></div>
                    <div className="split-item">
                      <span className="split-icon">📱</span>
                      <span className="split-label">Online</span>
                      <span className="split-amt">₹{Math.round(onlineTotal * 100) / 100}</span>
                    </div>
                  </div>
                </div>
                {todayBills.length === 0 ? (
                  <p className="placeholder-text">No bills yet today</p>
                ) : (
                  todayBills.map((b) => (
                    <div className="bill-item" key={b.id}>
                      <div className="item-info">
                        <p className="item-name">
                          {(b.items || []).length} items · {b.payment_type === "online" ? "📱 Online" : "💵 Cash"}
                        </p>
                        <p className="item-price">
                          {parseTime(b.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                      <div className="item-total">₹{b.total}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* ---------------- ADMIN TAB ---------------- */}
        {activeTab === "admin" && (
          <div>
            <p className="admin-heading">Manage your shop</p>
            <button className="outline-btn" onClick={() => setShowLooseBarcodes(true)}>
              🏷️ View & Print Loose Item Barcodes
            </button>

            <div className="admin-form">
              <p style={{ fontSize: "13px", fontWeight: "600" }}>Add your own item</p>
              <input
                placeholder="Barcode (leave empty if item has no barcode)"
                value={adminBarcode}
                onChange={(e) => setAdminBarcode(e.target.value)}
              />
              <input
                placeholder="Item name (e.g. Matchbox)"
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
              />
              <input
                placeholder="Price (₹)"
                type="number"
                value={adminPrice}
                onChange={(e) => setAdminPrice(e.target.value)}
              />
              <button className="generate-btn" onClick={addProduct}>+ Add Item</button>
            </div>

            <div style={{ marginTop: "20px" }}>
              <p className="admin-list-title">Your saved items and prices ({productList.length})</p>
              <p style={{ fontSize: "12px", color: "#888", marginBottom: "10px" }}>
                Prices saved here are used for your shop only. Delete an item to go back to the shared price.
              </p>
              {productList.length === 0 ? (
                <p className="placeholder-text">No items saved yet</p>
              ) : (
                productList.map((p) => (
                  <div className="bill-item" key={p.id}>
                    <div className="item-info">
                      <p className="item-name">{p.name}</p>
                      <p className="item-price">
                        {p.barcode.startsWith("MANUAL") ? "No barcode" : p.barcode}
                      </p>
                    </div>
                    <div className="item-total">₹{p.price}</div>
                    <button className="remove-btn" onClick={() => deleteProduct(p.id)}>×</button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {modal && (
        <ItemModal
          mode={modal.mode}
          barcode={modal.barcode}
          defaultName={modal.name || ""}
          loose={modal.loose}
          variants={modal.mode === "loose" ? loadVariants(modal.loose.barcode) : []}
          onClose={() => setModal(null)}
          onSave={
            modal.mode === "new" ? saveNewProduct : modal.mode === "loose" ? saveLoose : saveManual
          }
        />
      )}
    </div>
  );
}

export default App;