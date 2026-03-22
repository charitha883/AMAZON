// ===== NovaForge Preview Guard =====
const IS_PREVIEW = window.location.protocol === "about:";
if (IS_PREVIEW) {
  console.warn("Preview mode active: backend calls disabled");
}

const API_BASE = "http://localhost:5001/api";
    let authToken = localStorage.getItem("nova_auth_token") || "";
    let currentUser = null;
    let search = "";
    let cart = [];
    let wishlist = [];
    let orders = [];

    const products = [
      { id:"p1", name:"Wireless Earbuds Pro", category:"Electronics", price:49.99, delivery:"Tomorrow", img:"https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=800&q=80" },
      { id:"p2", name:"Smart Watch Active", category:"Wearables", price:79.00, delivery:"2-Day Delivery", img:"https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80" },
      { id:"p3", name:"Laptop Backpack", category:"Accessories", price:34.50, delivery:"Tomorrow", img:"https://images.unsplash.com/photo-1491637639811-60e2756cc1c7?auto=format&fit=crop&w=800&q=80" },
      { id:"p4", name:"Bluetooth Speaker", category:"Audio", price:39.90, delivery:"Same Day", img:"https://images.unsplash.com/photo-1545454675-3531b543be5d?auto=format&fit=crop&w=800&q=80" },
      { id:"p5", name:"Mechanical Keyboard", category:"Computers", price:89.99, delivery:"2-Day Delivery", img:"https://images.unsplash.com/photo-1517336714739-489689fd1ca8?auto=format&fit=crop&w=800&q=80" },
      { id:"p6", name:"Portable SSD 1TB", category:"Storage", price:99.00, delivery:"Tomorrow", img:"https://images.unsplash.com/photo-1593642632823-8f785ba67e45?auto=format&fit=crop&w=800&q=80" }
    ];

    function view(id) {
      document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
      const el = document.getElementById(id);
      if (el) el.classList.add("active");
      if (id === "orders") renderOrders();
      if (id === "cart") renderCart();
      if (id === "wishlist") renderWishlist();
    }

    function filteredProducts() {
      const q = search.trim().toLowerCase();
      if (!q) return products;
      return products.filter(p => (p.name + " " + p.category).toLowerCase().includes(q));
    }

    function renderProducts() {
      const list = filteredProducts();
      document.getElementById("resultCount").textContent = list.length + " products";
      const grid = document.getElementById("productGrid");
      grid.innerHTML = list.map(p => `
        <article class="product">
          <img src="${p.img}" alt="${p.name}" />
          <div class="meta">
            <h3>${p.name}</h3>
            <div class="muted">${p.category}</div>
            <div class="price">$${p.price.toFixed(2)}</div>
            <div class="delivery">Delivery: ${p.delivery}</div>
            <div class="actions">
              <button class="cart-btn" onclick="addToCart('${p.id}')">Add to Cart</button>
              <button class="wish-btn" onclick="toggleWish('${p.id}')">${wishlist.includes(p.id) ? "Wishlisted" : "Wishlist"}</button>
            </div>
          </div>
        </article>
      `).join("");
    }

    function addToCart(pid) {
      const p = products.find(x => x.id === pid);
      if (!p) return;
      const hit = cart.find(i => i.id === pid);
      if (hit) hit.qty += 1; else cart.push({ id:p.id, name:p.name, price:p.price, qty:1 });
      syncCounts();
    }

    function toggleWish(pid) {
      if (wishlist.includes(pid)) wishlist = wishlist.filter(x => x !== pid);
      else wishlist.push(pid);
      syncCounts();
      renderProducts();
    }

    function syncCounts() {
      document.getElementById("cartCount").textContent = String(cart.reduce((a,b)=>a+b.qty,0));
      document.getElementById("wishCount").textContent = String(wishlist.length);
    }

    function renderWishlist() {
      const host = document.getElementById("wishlistList");
      const items = products.filter(p => wishlist.includes(p.id));
      if (!items.length) {
        host.textContent = "No saved products yet.";
        return;
      }
      host.innerHTML = items.map(p => `<div class="row"><span>${p.name}</span><strong>$${p.price.toFixed(2)}</strong></div>`).join("");
    }

    function renderCart() {
      const host = document.getElementById("cartItems");
      if (!cart.length) {
        host.textContent = "Your cart is empty.";
        document.getElementById("cartTotal").textContent = "0.00";
        return;
      }
      host.innerHTML = cart.map(item => `
        <div class="row">
          <span>${item.name}</span>
          <div class="qty">
            <button onclick="qty('${item.id}',-1)">-</button>
            <span>${item.qty}</span>
            <button onclick="qty('${item.id}',1)">+</button>
          </div>
          <strong>$${(item.price * item.qty).toFixed(2)}</strong>
        </div>
      `).join("");
      const total = cart.reduce((a,b)=>a+(b.price*b.qty),0);
      document.getElementById("cartTotal").textContent = total.toFixed(2);
    }

    function qty(pid, d) {
      const hit = cart.find(i => i.id === pid);
      if (!hit) return;
      hit.qty += d;
      if (hit.qty <= 0) cart = cart.filter(i => i.id !== pid);
      syncCounts();
      renderCart();
    }

    function authHeaders() {
      const h = { "Content-Type": "application/json" };
      if (authToken) h.Authorization = "Bearer " + authToken;
      return h;
    }

    async function submitAuth(form, endpoint, messageId) {
      const email = form.querySelector('input[name="email"]').value.trim();
      const password = form.querySelector('input[name="password"]').value.trim();
      const msg = document.getElementById(messageId);
      msg.textContent = "";
      try {
        const res = await fetch("http://localhost:5001" + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          msg.textContent = data.error || "Authentication failed.";
          return;
        }
        authToken = data.token || "";
        if (authToken) localStorage.setItem("nova_auth_token", authToken);
        currentUser = data.user || { email };
        msg.textContent = endpoint.includes("signup") ? "Signup successful." : "Login successful.";
        syncAuthUI();
        await loadOrders();
        view("products");
      } catch (e) {
        msg.textContent = "Backend not reachable on port 5001.";
      }
    }

    async function restoreSession() {
      if (!authToken) return;
      try {
        const res = await fetch(API_BASE + "/auth/me", { headers: authHeaders() });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          currentUser = data.user;
          await loadOrders();
          syncAuthUI();
          return;
        }
      } catch {}
      authToken = "";
      currentUser = null;
      localStorage.removeItem("nova_auth_token");
      syncAuthUI();
    }

    function syncAuthUI() {
      const login = document.getElementById("navLogin");
      const signup = document.getElementById("navSignup");
      const logout = document.getElementById("logoutBtn");
      const on = !!currentUser;
      login.style.display = on ? "none" : "inline-block";
      signup.style.display = on ? "none" : "inline-block";
      logout.style.display = on ? "inline-block" : "none";
    }

    async function loadOrders() {
      if (!authToken) {
        orders = [];
        return;
      }
      try {
        const res = await fetch(API_BASE + "/orders/mine", { headers: authHeaders() });
        const data = await res.json().catch(() => ({}));
        orders = (res.ok && data.success && Array.isArray(data.orders)) ? data.orders : [];
      } catch {
        orders = [];
      }
      renderOrders();
    }

    async function checkout() {
      if (!currentUser) {
        alert("Login required before placing order.");
        view("login");
        return;
      }
      if (!cart.length) return;
      const total = cart.reduce((a,b)=>a+(b.price*b.qty),0);
      const items = cart.map(c => ({ id:c.id, name:c.name, price:c.price, qty:c.qty }));
      try {
        const res = await fetch(API_BASE + "/orders", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ items, total })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          alert(data.error || "Could not place order.");
          return;
        }
        cart = [];
        syncCounts();
        await loadOrders();
        view("orders");
      } catch {
        alert("Backend not reachable while placing order.");
      }
    }

    function renderOrders() {
      const host = document.getElementById("orderList");
      if (!orders.length) {
        host.textContent = "No orders yet.";
        return;
      }
      host.innerHTML = orders.map(o => `
        <div class="card" style="margin-top:8px;">
          <div class="row"><strong>Order #${o.order_id || o.id}</strong><span>${o.order_date || ""}</span></div>
          <div class="muted">Status: ${o.status || "placed"}</div>
          <div style="margin-top: 10px; font-weight: 600;">Ordered Items:</div>
          <div class="order-items-list">
            ${o.items.map(item => `
              <div class="order-item-detail">
                <span>${item.name} (x${item.qty})</span>
                <span>$${(item.price * item.qty).toFixed(2)}</span>
              </div>
            `).join("")}
          </div>
          <div class="row" style="margin-top:10px; padding-top:10px; border-top:1px solid #e2e8f0;">
            <strong>Total:</strong>
            <strong>$${Number(o.total_amount || 0).toFixed(2)}</strong>
          </div>
        </div>
      `).join("");
    }

    document.querySelectorAll("[data-view]").forEach(btn => btn.addEventListener("click", () => view(btn.getAttribute("data-view"))));
    document.getElementById("searchInput").addEventListener("input", e => { search = e.target.value; renderProducts(); });
    document.getElementById("checkoutBtn").addEventListener("click", checkout);
    document.getElementById("signup-form").addEventListener("submit", e => { e.preventDefault(); submitAuth(e.target, "/api/auth/signup", "signup-message"); });
    document.getElementById("login-form").addEventListener("submit", e => { e.preventDefault(); submitAuth(e.target, "/api/auth/login", "login-message"); });
    document.getElementById("logoutBtn").addEventListener("click", () => {
      currentUser = null;
      authToken = "";
      orders = [];
      localStorage.removeItem("nova_auth_token");
      syncAuthUI();
      view("products");
    });

    renderProducts();
    renderCart();
    syncCounts();
    syncAuthUI();
    restoreSession();