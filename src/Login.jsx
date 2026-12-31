import { useState } from "react";
import { supabase } from "./supabase";
import { shopEmail } from "./auth";

function Login({ onLogin }) {
  const [step, setStep] = useState("login");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [address, setAddress] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    setError("");
    const cleanPhone = phone.trim();
    if (!shopName.trim() || !ownerName.trim() || !address.trim() || !cleanPhone || !password) {
      setError("Please fill in all fields!");
      return;
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError("Enter a valid 10-digit phone number");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: shopEmail(cleanPhone),
      password,
    });

    if (signUpError) {
      setError(
        /already/i.test(signUpError.message)
          ? "This phone number is already registered. Please login."
          : signUpError.message
      );
      setLoading(false);
      return;
    }

    if (!data.session) {
      setError(
        "Setup needed: in Supabase go to Authentication → Sign In / Providers → Email and turn off 'Confirm email'."
      );
      setLoading(false);
      return;
    }

    const { data: shopRow, error: insertError } = await supabase
      .from("shops")
      .insert([{
        id: data.user.id,
        shop_name: shopName.trim(),
        owner_name: ownerName.trim(),
        phone: cleanPhone,
        address: address.trim(),
      }])
      .select()
      .single();

    if (insertError) {
      setError("Could not save shop details: " + insertError.message);
      setLoading(false);
      return;
    }

    onLogin(shopRow);
    setLoading(false);
  };

  const handleLogin = async () => {
    setError("");
    const cleanPhone = phone.trim();
    if (!cleanPhone || !password) {
      setError("Please enter phone and password!");
      return;
    }

    setLoading(true);
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: shopEmail(cleanPhone),
      password,
    });

    if (signInError) {
      setError("Wrong phone number or password!");
      setLoading(false);
      return;
    }

    const { data: shopRow } = await supabase
      .from("shops")
      .select("*")
      .eq("id", data.user.id)
      .maybeSingle();

    if (!shopRow) {
      await supabase.auth.signOut();
      setError("Shop details not found. Please contact support.");
      setLoading(false);
      return;
    }

    onLogin(shopRow);
    setLoading(false);
  };

  return (
    <div className="login-page">
      <div className="login-header">
        <div className="login-logo">🛒</div>
        <h1 className="login-title">KiranaQuick</h1>
        <p className="login-sub">Billing app for your shop</p>
      </div>

      <div className="login-card">
        <div className="login-tabs">
          <button
            className={step === "login" ? "ltab active" : "ltab"}
            onClick={() => { setStep("login"); setError(""); }}
          >Login</button>
          <button
            className={step === "register" ? "ltab active" : "ltab"}
            onClick={() => { setStep("register"); setError(""); }}
          >New Shop</button>
        </div>

        {step === "login" ? (
          <div className="login-form">
            <p className="form-label">Phone Number</p>
            <input
              placeholder="Enter your phone number"
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            />
            <p className="form-label">Password</p>
            <input
              placeholder="Enter your password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
            />
            {error && <p className="form-error">{error}</p>}
            <button className="login-btn" onClick={handleLogin} disabled={loading}>
              {loading ? "Logging in..." : "Login →"}
            </button>
          </div>
        ) : (
          <div className="login-form">
            <p className="form-label">Shop Name</p>
            <input placeholder="e.g. Raju General Store" value={shopName} onChange={(e) => setShopName(e.target.value)} />
            <p className="form-label">Owner Name</p>
            <input placeholder="e.g. Raju Kumar" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
            <p className="form-label">Phone Number</p>
            <input
              placeholder="e.g. 9876543210"
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            />
            <p className="form-label">Shop Address</p>
            <input placeholder="e.g. 12 Main Road, Hubballi" value={address} onChange={(e) => setAddress(e.target.value)} />
            <p className="form-label">Set Password (at least 6 characters)</p>
            <input
              placeholder="Also unlocks your Sales tab"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && <p className="form-error">{error}</p>}
            <button className="login-btn" onClick={handleRegister} disabled={loading}>
              {loading ? "Registering..." : "Register Shop →"}
            </button>
          </div>
        )}
      </div>

      <p className="login-footer">Your data is safe and private</p>
    </div>
  );
}

export default Login;