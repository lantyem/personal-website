import { supabase } from "/assets/supabase.js";

const state = {
  role: "user",
  usernameById: {},
  profiles: [],
  holdings: [],
  prices: {},
  lastUpdated: null,
};

const $ = (id) => document.getElementById(id);
const EMAIL_DOMAIN = "tracker.local";

function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

function emailFor(username) {
  return `${normalizeUsername(username)}@${EMAIL_DOMAIN}`;
}

function setStatus(message, isError = false) {
  const el = $("status");
  if (el) {
    el.textContent = message;
    el.classList.toggle("error", isError);
  }
}

function setDashboardStatus(message, isError = false) {
  const el = $("dashboard-status");
  if (el) {
    el.textContent = message;
    el.classList.toggle("error", isError);
  }
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

async function fetchPrices(tickers) {
  const uniqueTickers = [...new Set(tickers.map((t) => t.toUpperCase()))];
  if (uniqueTickers.length === 0) return;

  try {
    const { data, error } = await supabase.functions.invoke("stock-price", {
      body: { tickers: uniqueTickers },
    });

    if (!error && data?.prices) {
      for (const [ticker, price] of Object.entries(data.prices)) {
        state.prices[ticker] = typeof price === "number" ? price : null;
      }
    }
  } catch {
    // fallback or ignore network failure on prices
  }

  // Ensure any missing tickers default to null
  for (const t of uniqueTickers) {
    if (state.prices[t] === undefined) {
      if (t === "VMFXX" || t === "CASH" || t === "SPAXX") {
        state.prices[t] = 1.0;
      } else {
        state.prices[t] = null;
      }
    }
  }

  state.lastUpdated = new Date();
  updateLastUpdatedLabel();
}

function updateLastUpdatedLabel() {
  const el = $("last-updated");
  if (el && state.lastUpdated) {
    el.textContent = `Quotes updated: ${state.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` ;
  }
}

async function enterApp(user) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, username, id")
    .eq("id", user.id)
    .maybeSingle();

  state.role = profile?.role ?? "user";
  const fallbackUsername = user.email?.split("@")[0] ?? "user";
  const currentUsername = profile?.username || fallbackUsername;

  $("who").textContent = currentUsername;
  $("dashboard-title").textContent =
    state.role === "admin" ? "All Portfolios (Admin)" : "Your Portfolio";

  $("login-section").hidden = true;
  $("dashboard").hidden = false;
  $("admin-controls").hidden = state.role !== "admin";
  setStatus("");

  await loadData();
}

function showAuth() {
  $("dashboard").hidden = true;
  $("login-section").hidden = false;
  $("portfolio-container").replaceChildren();
}

async function loadData() {
  setDashboardStatus("Loading portfolios…");

  const [holdingsRes, profilesRes] = await Promise.all([
    supabase.from("holdings").select("id, user_id, ticker, shares").order("ticker", { ascending: true }),
    supabase.from("profiles").select("id, username").order("username", { ascending: true }),
  ]);

  if (holdingsRes.error) {
    setDashboardStatus(holdingsRes.error.message, true);
    return;
  }

  state.holdings = holdingsRes.data ?? [];
  state.profiles = profilesRes.data ?? [];
  state.usernameById = Object.fromEntries(
    state.profiles.map((p) => [p.id, p.username]),
  );

  // Populate admin user select dropdown
  const userSelect = $("admin-user-select");
  if (userSelect) {
    userSelect.replaceChildren();
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "Select user...";
    userSelect.appendChild(defaultOpt);

    state.profiles.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.username;
      userSelect.appendChild(opt);
    });
  }

  const allTickers = state.holdings.map((h) => h.ticker);
  await fetchPrices(allTickers);

  await render();
  setDashboardStatus("");
}

async function render() {
  const container = $("portfolio-container");
  container.replaceChildren();

  const isAdmin = state.role === "admin";

  if (isAdmin) {
    // Group holdings by user_id
    const holdingsByUser = {};
    state.profiles.forEach((p) => {
      holdingsByUser[p.id] = [];
    });
    state.holdings.forEach((h) => {
      if (!holdingsByUser[h.user_id]) {
        holdingsByUser[h.user_id] = [];
      }
      holdingsByUser[h.user_id].push(h);
    });

    let grandTotal = 0;
    let anyPriced = false;

    const wrapper = document.createElement("div");
    wrapper.className = "admin-portfolios-grid";

    // Grand total banner for admin (placed at top)
    if (anyPriced) {
      const banner = document.createElement("div");
      banner.className = "card grand-total-card";
      banner.innerHTML = `<h2>Total Assets Under Management: ${formatMoney(grandTotal)}</h2>`;
      container.appendChild(banner);
    }

    Object.entries(holdingsByUser).forEach(([userId, userHoldings]) => {
      const username = state.usernameById[userId] ?? userId.slice(0, 8);
      
      let userTotal = 0;
      let userPriced = false;

      const card = document.createElement("div");
      card.className = "card portfolio-card";

      const h2 = document.createElement("h2");
      h2.textContent = username;
      card.appendChild(h2);

      if (userHoldings.length === 0) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "No holdings.";
        card.appendChild(p);
      } else {
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        thead.innerHTML = "<tr><th>Ticker</th><th>Shares</th><th>Price</th><th>Value</th><th>Actions</th></tr>";
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        userHoldings.forEach((row) => {
          const price = state.prices[row.ticker.toUpperCase()] ?? null;
          const initialShares = Number(row.shares);
          const value = price === null ? null : price * initialShares;

          if (value !== null) {
            userTotal += value;
            anyPriced = true;
            userPriced = true;
          }

          const tr = document.createElement("tr");

          // Ticker cell
          const tdTicker = document.createElement("td");
          tdTicker.textContent = row.ticker.toUpperCase();
          tr.appendChild(tdTicker);

          // Shares input cell
          const tdShares = document.createElement("td");
          const input = document.createElement("input");
          input.type = "number";
          input.step = "any";
          input.min = "0";
          input.value = row.shares;
          input.className = "shares-input";
          tdShares.appendChild(input);
          tr.appendChild(tdShares);

          // Price cell
          const tdPrice = document.createElement("td");
          tdPrice.textContent = price === null ? "N/A" : formatMoney(price);
          tr.appendChild(tdPrice);

          // Value cell (live recalculating)
          const tdValue = document.createElement("td");
          tdValue.textContent = value === null ? "N/A" : formatMoney(value);
          tr.appendChild(tdValue);

          // Live recalculate on input change
          input.addEventListener("input", () => {
            const newShares = Number(input.value);
            if (price !== null && Number.isFinite(newShares)) {
              tdValue.textContent = formatMoney(price * newShares);
            } else {
              tdValue.textContent = "N/A";
            }
          });

          // Actions cell
          const tdActions = document.createElement("td");
          tdActions.className = "action-buttons";

          const saveBtn = document.createElement("button");
          saveBtn.type = "button";
          saveBtn.textContent = "Save";
          saveBtn.className = "btn-sm";
          saveBtn.addEventListener("click", () => saveShares(row.id, input.value));
          tdActions.appendChild(saveBtn);

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.textContent = "Delete";
          delBtn.className = "btn-sm btn-danger";
          delBtn.addEventListener("click", () => deleteHolding(row.id));
          tdActions.appendChild(delBtn);

          tr.appendChild(tdActions);
          tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        card.appendChild(table);

        const tfoot = document.createElement("div");
        tfoot.className = "user-card-total";
        tfoot.innerHTML = `<strong>Account Value:</strong> ${userPriced ? formatMoney(userTotal) : "N/A"}`;
        card.appendChild(tfoot);

        grandTotal += userTotal;
      }

      wrapper.appendChild(card);
    });

    container.appendChild(wrapper);

  } else {
    // Regular user view (shows only their holdings)
    const authRes = await supabase.auth.getUser();
    const user = authRes?.data?.user;
    if (!user) return;
    const myHoldings = state.holdings.filter((h) => h.user_id === user.id);

    const card = document.createElement("div");
    card.className = "card";

    if (myHoldings.length === 0) {
      card.innerHTML = "<p>No holdings found in your portfolio. Contact an admin to add positions.</p>";
      container.appendChild(card);
      return;
    }

    let total = 0;
    let priced = false;

    const table = document.createElement("table");
    const thead = document.createElement("thead");
    thead.innerHTML = "<tr><th>Ticker</th><th>Shares</th><th>Current Price</th><th>Value</th></tr>";
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    myHoldings.forEach((row) => {
      const price = state.prices[row.ticker.toUpperCase()] ?? null;
      const value = price === null ? null : price * Number(row.shares);
      if (value !== null) {
        total += value;
        priced = true;
      }

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${row.ticker.toUpperCase()}</td>
        <td>${row.shares}</td>
        <td>${price === null ? "N/A" : formatMoney(price)}</td>
        <td>${value === null ? "N/A" : formatMoney(value)}</td>
      `;
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);

    const tfoot = document.createElement("tfoot");
    tfoot.innerHTML = `<tr><td colspan="3"><strong>Total Account Value</strong></td><td><strong>${priced ? formatMoney(total) : "N/A"}</strong></td></tr>`;
    table.appendChild(tfoot);

    card.appendChild(table);
    container.appendChild(card);
  }
}

async function saveShares(id, value) {
  const shares = Number(value);
  if (!Number.isFinite(shares) || shares < 0) {
    setDashboardStatus("Shares must be a valid non-negative number.", true);
    return;
  }

  setDashboardStatus("Saving shares…");
  const { error } = await supabase
    .from("holdings")
    .update({ shares })
    .eq("id", id);

  if (error) {
    setDashboardStatus(error.message, true);
    return;
  }

  await loadData();
  setDashboardStatus("Saved successfully.");
}

async function deleteHolding(id) {
  if (!confirm("Are you sure you want to delete this holding?")) return;

  setDashboardStatus("Deleting holding…");
  const { error } = await supabase.from("holdings").delete().eq("id", id);

  if (error) {
    setDashboardStatus(error.message, true);
    return;
  }

  await loadData();
  setDashboardStatus("Holding deleted.");
}

async function onAddHolding(event) {
  event.preventDefault();
  const userId = $("admin-user-select").value;
  const ticker = $("admin-ticker-input").value.trim().toUpperCase();
  const shares = Number($("admin-shares-input").value);

  if (!userId || !ticker || !Number.isFinite(shares) || shares < 0) {
    setDashboardStatus("Please provide a user, valid ticker, and non-negative shares.", true);
    return;
  }

  setDashboardStatus("Adding/updating holding…");

  // Upsert holding (user_id + ticker is unique)
  const { error } = await supabase.from("holdings").upsert(
    { user_id: userId, ticker, shares },
    { onConflict: "user_id,ticker" }
  );

  if (error) {
    setDashboardStatus(error.message, true);
    return;
  }

  $("admin-ticker-input").value = "";
  $("admin-shares-input").value = "";
  await loadData();
  setDashboardStatus("Holding saved successfully.");
}

async function onLogin(event) {
  event.preventDefault();
  console.log("onLogin triggered for username:", $("login-username").value);
  setStatus("Signing in…");

  try {
    const email = emailFor($("login-username").value);
    const password = $("login-password").value;
    console.log("Attempting sign in with email:", email);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    console.log("signInWithPassword result:", { data, error });

    if (error) {
      setStatus(`Sign in failed: ${error.message}`, true);
      return;
    }

    if (data.session) await enterApp(data.session.user);
  } catch (err) {
    console.error("Sign in exception:", err);
    setStatus(`Sign in failed: ${err.message ?? err}`, true);
  }
}

async function onSignup(event) {
  event.preventDefault();
  setStatus("Creating account…");

  const username = normalizeUsername($("signup-username").value);

  if (!/^[a-z0-9._-]+$/.test(username)) {
    setStatus(
      "Username may only use letters, numbers, dot, dash, underscore.",
      true,
    );
    return;
  }

  try {
    const { data, error } = await supabase.auth.signUp({
      email: emailFor(username),
      password: $("signup-password").value,
      options: {
        data: { username },
      },
    });

    if (error) {
      setStatus(
        error.message.toLowerCase().includes("registered")
          ? "That username is taken."
          : error.message,
        true,
      );
      return;
    }

    if (data.session) {
      setStatus("Account created. You are signed in.");
      await enterApp(data.session.user);
    } else {
      setStatus("Account created. You can sign in now.");
    }
  } catch (err) {
    setStatus(`Sign up failed: ${err.message ?? err}`, true);
  }
}

async function init() {
  const loginForm = $("login-form");
  const signupForm = $("signup-form");
  const logoutBtn = $("logout");
  const refreshBtn = $("refresh-prices");
  const addHoldingForm = $("add-holding-form");

  if (loginForm) loginForm.addEventListener("submit", onLogin);
  if (signupForm) signupForm.addEventListener("submit", onSignup);
  if (logoutBtn) logoutBtn.addEventListener("click", () => supabase.auth.signOut());
  if (refreshBtn) refreshBtn.addEventListener("click", async () => {
    setDashboardStatus("Refreshing quotes…");
    const tickers = state.holdings.map((h) => h.ticker);
    await fetchPrices(tickers);
    await render();
    setDashboardStatus("Quotes refreshed.");
  });
  if (addHoldingForm) addHoldingForm.addEventListener("submit", onAddHolding);

  let initialSessionHandled = false;

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (session) {
    initialSessionHandled = true;
    await enterApp(session.user);
  } else {
    showAuth();
  }

  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === "SIGNED_IN" && session) {
      if (initialSessionHandled) {
        initialSessionHandled = false;
        return;
      }
      await enterApp(session.user);
    } else if (event === "SIGNED_OUT") {
      initialSessionHandled = false;
      showAuth();
    }
  });
}

init();
