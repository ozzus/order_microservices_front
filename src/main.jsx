import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  LogIn,
  LogOut,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Upload,
  User,
  UserPlus,
} from 'lucide-react';
import './styles.css';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1';
const tokenKey = 'order_console_token';
const adminKey = 'order_console_is_admin';
const userEmailKey = 'order_console_user_email';
const ADDONS = [
  { id: 'caramel', name: 'Карамельный сироп', price: 20 },
  { id: 'banana', name: 'Банановый сироп', price: 20 },
  { id: 'coconut', name: 'Кокосовый сироп', price: 20 },
];
const VOLUMES = [
  { value: 200, label: '200 мл', priceDelta: 0 },
  { value: 300, label: '300 мл', priceDelta: 40 },
];

const formatMoney = (value) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 }).format(Number(value || 0));

const normalizeList = (value) => {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
};

const getCartEntry = (entry) => {
  if (!entry) return { quantity: 0, volume: null, addons: [] };
  if (typeof entry === 'number') return { quantity: entry, volume: null, addons: [] };
  return { quantity: Number(entry.quantity || 0), volume: entry.volume || null, addons: normalizeList(entry.addons) };
};

const isDrink = (product) => String(product?.category || '').toLowerCase().includes('напит');

const isSandwich = (product) => {
  const text = `${product?.name || ''} ${product?.category || ''}`.toLowerCase();
  return text.includes('сендвич') || text.includes('сэндвич') || text.includes('выпеч');
};

const getUnitPrice = (product, options = {}) => {
  const base = Number(product?.price || 0);
  const volumeDelta = VOLUMES.find((item) => item.value === Number(options.volume))?.priceDelta || 0;
  const addonsTotal = normalizeList(options.addons).reduce((sum, id) => sum + (ADDONS.find((addon) => addon.id === id)?.price || 0), 0);
  return base + volumeDelta + addonsTotal;
};

const statusLabel = (status) =>
  ({
    0: 'Создан',
    1: 'Готовится',
    2: 'Готов к выдаче',
    3: 'Отменен',
    PENDING: 'В обработке',
    PROCESSING: 'Готовится',
    PAID: 'Оплачен',
    PREPARING: 'Готовится',
    READY: 'Готов к выдаче',
    CREATED: 'Создан',
    COMPLETED: 'Готов к выдаче',
    CANCELLED: 'Отменен',
  })[String(status || '').toUpperCase()] || status || 'В обработке';

const itemProductId = (item) => item.product_id || item.productId || item.ProductId || item.productID;

const statusClass = (status) => {
  const value = String(status || '').toUpperCase();
  if (value === '1' || value === 'PROCESSING' || value === 'PREPARING' || value === 'PENDING') return 'processing';
  if (value === '2' || value === 'COMPLETED' || value === 'READY') return 'completed';
  if (value === '3' || value === 'CANCELLED' || value === 'CANCELED') return 'cancelled';
  return 'created';
};

const canCancelOrder = (status) => !['2', '3', 'COMPLETED', 'READY', 'CANCELLED', 'CANCELED'].includes(String(status || '').toUpperCase());

async function request(path, { method = 'GET', token, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !formData) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: formData ? formData : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Сервер недоступен. Убедитесь, что бэкенд запущен.');
  }

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    if (response.status === 401) {
      localStorage.removeItem(tokenKey);
      localStorage.removeItem(adminKey);
      localStorage.removeItem(userEmailKey);
    }
    throw new Error(data?.error || data?.details || `HTTP ${response.status}`);
  }
  return data;
}

function App() {
  const [token, setToken] = useState(localStorage.getItem(tokenKey) || '');
  const [isAdmin, setIsAdmin] = useState(localStorage.getItem(adminKey) === 'true');
  const [userEmail, setUserEmail] = useState(localStorage.getItem(userEmailKey) || '');
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [adminOrders, setAdminOrders] = useState([]);
  const [cart, setCart] = useState({});
  const [activeView, setActiveView] = useState('catalog');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState({ products: false, orders: false, admin: false });
  const [notice, setNotice] = useState(null);
  const [paying, setPaying] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '' });
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [customizer, setCustomizer] = useState({ volume: 200, addons: [], quantity: 1 });
  const [productForm, setProductForm] = useState({
    name: '',
    category: '',
    description: '',
    volume: 500,
    price: 100,
    quantity_in_stock: 10,
    image: null,
  });

  const authed = Boolean(token);
  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([id, entry]) => {
        const product = products.find((item) => item.id === id);
        const normalized = getCartEntry(entry);
        return product && normalized.quantity > 0 ? { product, ...normalized, unitPrice: getUnitPrice(product, normalized) } : null;
      })
      .filter(Boolean);
  }, [cart, products]);

  const recommendedProducts = useMemo(() => products.filter(isSandwich).slice(0, 2), [products]);

  const filteredProducts = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return products;
    return products.filter((item) => {
      return [item.name, item.category, item.description].some((field) => String(field || '').toLowerCase().includes(term));
    });
  }, [products, query]);

  const cartTotal = cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  function showNotice(type, message) {
    setNotice({ type, message });
    window.clearTimeout(showNotice.timer);
    showNotice.timer = window.setTimeout(() => setNotice(null), 4500);
  }

  async function loadProducts() {
    if (!token) {
      setProducts([]);
      return;
    }
    setLoading((state) => ({ ...state, products: true }));
    try {
      const data = await request('/inventory/goods', { token });
      setProducts(normalizeList(data?.goods));
    } catch (error) {
      showNotice('error', `Не удалось загрузить товары: ${error.message}`);
    } finally {
      setLoading((state) => ({ ...state, products: false }));
    }
  }

  async function loadOrders() {
    if (!token) return;
    setLoading((state) => ({ ...state, orders: true }));
    try {
      const data = await request('/order/list-orders/me?limit=50&offset=0', { token });
      setOrders(normalizeList(data?.orders));
    } catch (error) {
      showNotice('error', `Не удалось загрузить заказы: ${error.message}`);
    } finally {
      setLoading((state) => ({ ...state, orders: false }));
    }
  }

  async function loadAdminOrders() {
    if (!token || !isAdmin) return;
    setLoading((state) => ({ ...state, admin: true }));
    try {
      const data = await request('/admin/orders?limit=100&offset=0', { token });
      setAdminOrders(normalizeList(data?.orders));
    } catch (error) {
      showNotice('error', `Не удалось загрузить админские заказы: ${error.message}`);
    } finally {
      setLoading((state) => ({ ...state, admin: false }));
    }
  }

  useEffect(() => {
    loadProducts();
  }, [token]);

  useEffect(() => {
    if (authed) loadOrders();
    if (authed && isAdmin) loadAdminOrders();
  }, [authed, isAdmin]);

  async function submitAuth(event) {
    event.preventDefault();
    try {
      if (authMode === 'register') {
        await request('/register', { method: 'POST', body: { email: authForm.email, password: authForm.password } });
        showNotice('success', 'Пользователь создан. Теперь можно войти.');
        setAuthMode('login');
        return;
      }

      const data = await request('/login', { method: 'POST', body: { email: authForm.email, password: authForm.password } });
      localStorage.setItem(tokenKey, data.token);
      localStorage.setItem(adminKey, String(Boolean(data.is_admin)));
      localStorage.setItem(userEmailKey, authForm.email);
      setToken(data.token);
      setIsAdmin(Boolean(data.is_admin));
      setUserEmail(authForm.email);
      showNotice('success', data.is_admin ? 'Вход администратора выполнен.' : 'Вход выполнен.');
      setActiveView('catalog');
    } catch (error) {
      showNotice('error', error.message);
    }
  }

  function logout() {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(adminKey);
    localStorage.removeItem(userEmailKey);
    setToken('');
    setIsAdmin(false);
    setUserEmail('');
    setOrders([]);
    setAdminOrders([]);
    setCart({});
    setActiveView('catalog');
    showNotice('success', 'Сессия завершена.');
  }

  function openProduct(product) {
    const current = getCartEntry(cart[product.id]);
    setSelectedProduct(product);
    setCustomizer({
      volume: current.volume || Number(product.volume || 200),
      addons: current.addons,
      quantity: current.quantity || 1,
    });
  }

  function closeProduct() {
    setSelectedProduct(null);
  }

  function toggleAddon(addonId) {
    setCustomizer((state) => ({
      ...state,
      addons: state.addons.includes(addonId) ? state.addons.filter((id) => id !== addonId) : [...state.addons, addonId],
    }));
  }

  function addToCart(product, options = {}) {
    setCart((state) => {
      const current = getCartEntry(state[product.id]);
      return {
        ...state,
        [product.id]: {
          ...current,
          ...options,
          quantity: Number(options.quantity || current.quantity + 1),
        },
      };
    });
  }

  function changeQuantity(productId, nextQuantity) {
    setCart((state) => {
      const updated = { ...state };
      if (nextQuantity <= 0) delete updated[productId];
      else updated[productId] = { ...getCartEntry(updated[productId]), quantity: nextQuantity };
      return updated;
    });
  }

  function addCustomizedProduct() {
    if (!selectedProduct) return;
    addToCart(selectedProduct, {
      volume: customizer.volume,
      addons: customizer.addons,
      quantity: customizer.quantity,
    });
    closeProduct();
  }

  async function createOrder() {
    if (!token) {
      showNotice('error', 'Войдите, чтобы оформить заказ.');
      setActiveView('auth');
      return;
    }
    if (!cartItems.length) return;

    try {
      setPaying(true);
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      const payload = {
        items: cartItems.map(({ product, quantity }) => ({ product_id: product.id, quantity })),
      };
      const data = await request('/order/create-order', { method: 'POST', token, body: payload });
      setCart({});
      showNotice('success', `Оплата прошла. Заказ ${orderNumber(data.order_id)} готовится.`);
      await Promise.all([loadOrders(), loadProducts()]);
      if (isAdmin) await loadAdminOrders();
      setActiveView('profile');
    } catch (error) {
      showNotice('error', `Оплата или создание заказа не прошли: ${error.message}`);
    } finally {
      setPaying(false);
    }
  }

  async function deleteProduct(id) {
    try {
      await request(`/inventory/${id}`, { method: 'DELETE', token });
      showNotice('success', 'Товар удален.');
      await loadProducts();
    } catch (error) {
      showNotice('error', `Не удалось удалить товар: ${error.message}`);
    }
  }

  async function cancelOrder(orderId) {
    try {
      await request(`/order/${orderId}/cancel`, { method: 'PATCH', token });
      showNotice('success', `Заказ ${orderNumber(orderId)} отменен.`);
      await loadOrders();
      if (isAdmin) await loadAdminOrders();
    } catch (error) {
      showNotice('error', `Не удалось отменить заказ: ${error.message}`);
    }
  }

  async function updateOrderStatus(orderId, status) {
    try {
      await request(`/admin/orders/${orderId}/status`, { method: 'PATCH', token, body: { status } });
      showNotice('success', `Статус заказа ${orderNumber(orderId)} обновляется.`);
      window.setTimeout(() => {
        loadAdminOrders();
        loadOrders();
      }, 700);
    } catch (error) {
      showNotice('error', `Не удалось обновить статус: ${error.message}`);
    }
  }

  async function submitProduct(event) {
    event.preventDefault();
    if (!productForm.image) {
      showNotice('error', 'Выберите изображение товара.');
      return;
    }

    const form = new FormData();
    Object.entries(productForm).forEach(([key, value]) => {
      if (value !== null) form.append(key, value);
    });

    try {
      await request('/inventory/add-good', { method: 'POST', token, formData: form });
      setProductForm({ name: '', category: '', description: '', volume: 500, price: 100, quantity_in_stock: 10, image: null });
      showNotice('success', 'Товар добавлен.');
      await loadProducts();
    } catch (error) {
      showNotice('error', `Не удалось добавить товар: ${error.message}`);
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <PackageCheck size={22} />
          </div>
          <div>
            <strong>Order Console</strong>
            <span>commerce ops</span>
          </div>
        </div>

        <nav className="nav-list">
          <button className={activeView === 'catalog' ? 'active' : ''} onClick={() => setActiveView('catalog')}>
            <Boxes size={18} /> Каталог
          </button>
          <button className={activeView === 'cart' ? 'active' : ''} onClick={() => setActiveView('cart')}>
            <ShoppingCart size={18} /> Корзина <em>{cartItems.length}</em>
          </button>
          <button className={activeView === 'profile' ? 'active' : ''} onClick={() => setActiveView('profile')} disabled={!authed}>
            <User size={18} /> Профиль
          </button>
          {isAdmin && (
            <>
              <button className={activeView === 'adminOrders' ? 'active' : ''} onClick={() => setActiveView('adminOrders')}>
                <ShieldCheck size={18} /> Все заказы
              </button>
              <button className={activeView === 'inventory' ? 'active' : ''} onClick={() => setActiveView('inventory')}>
                <Upload size={18} /> Товары
              </button>
            </>
          )}
        </nav>

        <div className="session-box">
          {authed ? (
            <>
              <div className="role-pill">{isAdmin ? 'Администратор' : 'Покупатель'}</div>
              <button className="secondary-button" onClick={logout}>
                <LogOut size={17} /> Выйти
              </button>
            </>
          ) : (
            <button className="primary-button" onClick={() => setActiveView('auth')}>
              <LogIn size={17} /> Войти
            </button>
          )}
        </div>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div>
            <h1>{viewTitle(activeView)}</h1>
          </div>
          <div className="topbar-actions">
            {paying && <span className="payment-pill">Mock-оплата...</span>}
            <button className="icon-button" onClick={() => Promise.all([loadProducts(), loadOrders(), loadAdminOrders()])} title="Обновить">
              <RefreshCw size={18} />
            </button>
            <button className="primary-button compact" onClick={() => setActiveView(authed ? 'cart' : 'auth')}>
              <ChevronRight size={17} /> {authed ? 'Оформить' : 'Войти'}
            </button>
          </div>
        </header>

        {notice && (
          <div className={`notice ${notice.type}`}>
            {notice.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            {notice.message}
          </div>
        )}

        {activeView === 'catalog' && (
          <section className="content-grid">
            <div className="catalog-area">
              <div className="toolbar">
                <label className="search-box">
                  <Search size={18} />
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по товарам" />
                </label>
                <span className="muted">{filteredProducts.length} позиций</span>
              </div>
              {loading.products ? (
                <SkeletonGrid />
              ) : authed ? (
                <ProductGrid products={filteredProducts} cart={cart} onAdd={addToCart} onChange={changeQuantity} onOpen={openProduct} />
              ) : (
                <EmptyState icon={<LogIn />} title="Войдите в аккаунт" text="Каталог и оформление заказов доступны после авторизации." />
              )}
            </div>
            <CartPanel
              cartItems={cartItems}
              total={cartTotal}
              onChange={changeQuantity}
              onCheckout={createOrder}
              recommendations={recommendedProducts}
              onAddRecommendation={addToCart}
            />
          </section>
        )}

        {activeView === 'cart' && (
          <CartView
            cartItems={cartItems}
            total={cartTotal}
            onChange={changeQuantity}
            onCheckout={createOrder}
            recommendations={recommendedProducts}
            onAddRecommendation={addToCart}
          />
        )}
        {activeView === 'profile' && (
          <UserProfile
            email={userEmail}
            isAdmin={isAdmin}
            orders={orders}
            products={products}
            loading={loading.orders}
            onCancel={cancelOrder}
            onGoCatalog={() => setActiveView('catalog')}
          />
        )}
        {activeView === 'adminOrders' && (
          <OrdersTable
            orders={adminOrders}
            products={products}
            onStatusChange={updateOrderStatus}
            loading={loading.admin}
            title="Заказы магазина"
            showUser
            admin
          />
        )}
        {activeView === 'inventory' && (
          <InventoryAdmin products={products} form={productForm} setForm={setProductForm} onSubmit={submitProduct} onDelete={deleteProduct} />
        )}
        {activeView === 'auth' && (
          <AuthPanel mode={authMode} setMode={setAuthMode} form={authForm} setForm={setAuthForm} onSubmit={submitAuth} />
        )}
      </main>
      {selectedProduct && (
        <ProductDialog
          product={selectedProduct}
          value={customizer}
          setValue={setCustomizer}
          onToggleAddon={toggleAddon}
          onClose={closeProduct}
          onSubmit={addCustomizedProduct}
        />
      )}
    </div>
  );
}

function viewTitle(view) {
  return {
    profile: 'Профиль',
    catalog: 'Каталог товаров',
    cart: 'Корзина',
    orders: 'Мои заказы',
    adminOrders: 'Админ: все заказы',
    inventory: 'Админ: товары',
    auth: 'Вход в аккаунт',
  }[view];
}

function ProductGrid({ products, cart, onAdd, onChange, onOpen }) {
  if (!products.length) return <EmptyState icon={<Boxes />} title="Товары не найдены" text="Проверьте склад или измените поисковый запрос." />;
  return (
    <div className="product-grid">
      {products.map((product) => {
        const inCart = getCartEntry(cart[product.id]).quantity;
        const stock = Number(product.quantity_in_stock || 0);
        return (
          <article className="product-card" key={product.id} onClick={() => onOpen(product)}>
            <div className="product-media">
              {product.image_link ? <img src={product.image_link} alt={product.name} /> : <div className="image-fallback">{product.name?.slice(0, 2)}</div>}
              <span className={stock > 0 ? 'stock' : 'stock empty'}>{stock > 0 ? `${stock} шт.` : 'нет'}</span>
            </div>
            <div className="product-body">
              <span className="category">{product.category || 'Без категории'}</span>
              <h2>{product.name}</h2>
              <p>{product.description || 'Описание товара пока не заполнено.'}</p>
              <div className="product-footer">
                <div className="product-meta">
                  <strong>{formatMoney(product.price)}</strong>
                  <span>{isDrink(product) && product.volume ? `${product.volume} мл` : '1 шт'}</span>
                </div>
                {inCart ? (
                  <div className="card-qty" onClick={(event) => event.stopPropagation()}>
                    <button onClick={() => onChange(product.id, inCart - 1)} title="Уменьшить">
                      <Minus size={15} />
                    </button>
                    <b>{inCart}</b>
                    <button onClick={() => onAdd(product)} title="Увеличить" disabled={stock <= 0}>
                      <Plus size={15} />
                    </button>
                  </div>
                ) : (
                  <button
                    className="icon-text-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onAdd(product);
                    }}
                    disabled={stock <= 0}
                  >
                    Добавить
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function CartPanel(props) {
  return (
    <aside className="side-panel">
      <h2>Текущий заказ</h2>
      <CartLines {...props} compact />
    </aside>
  );
}

function CartView(props) {
  return (
    <section className="wide-panel">
      <h2>Проверка корзины</h2>
      <CartLines {...props} />
    </section>
  );
}

function CartLines({ cartItems, total, onChange, onCheckout, recommendations = [], onAddRecommendation }) {
  if (!cartItems.length) return <EmptyState icon={<ShoppingCart />} title="Корзина пустая" text="Добавьте товары из каталога." />;
  return (
    <div className="cart-lines">
      {cartItems.map(({ product, quantity }) => (
        <div className="cart-line" key={product.id}>
          <div>
            <strong>{product.name}</strong>
            <span>
              {formatMoney(getUnitPrice(product, cartItems.find((item) => item.product.id === product.id)))} за шт.
              {product.volume ? ` · ${cartItems.find((item) => item.product.id === product.id)?.volume || product.volume} мл` : ''}
            </span>
            {cartItems.find((item) => item.product.id === product.id)?.addons?.length ? (
              <em>{cartItems.find((item) => item.product.id === product.id).addons.map((id) => ADDONS.find((addon) => addon.id === id)?.name).filter(Boolean).join(', ')}</em>
            ) : null}
          </div>
          <div className="qty-control">
            <button onClick={() => onChange(product.id, quantity - 1)} title="Уменьшить">
              <Minus size={15} />
            </button>
            <b>{quantity}</b>
            <button onClick={() => onChange(product.id, quantity + 1)} title="Увеличить">
              <Plus size={15} />
            </button>
          </div>
        </div>
      ))}
      <div className="cart-total">
        <span>Итого</span>
        <strong>{formatMoney(total)}</strong>
      </div>
      {recommendations.length > 0 && (
        <div className="recommendations">
          <span>Что-то еще?</span>
          <div className="recommendation-grid">
            {recommendations.map((product) => (
              <button type="button" className="recommendation-card" key={product.id} onClick={() => onAddRecommendation(product)}>
                {product.image_link && <img src={product.image_link} alt="" />}
                <strong>{product.name}</strong>
                <small>{formatMoney(product.price)}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="primary-button full" onClick={onCheckout}>
        <PackageCheck size={18} /> Создать заказ
      </button>
    </div>
  );
}

function ProductDialog({ product, value, setValue, onToggleAddon, onClose, onSubmit }) {
  const drink = isDrink(product);
  const unitPrice = getUnitPrice(product, value);
  const total = unitPrice * value.quantity;
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <section className="product-dialog" onClick={(event) => event.stopPropagation()}>
        <button className="dialog-close" type="button" onClick={onClose} title="Закрыть">
          ×
        </button>
        <div className="dialog-product">
          <div className="dialog-media">
            {product.image_link ? <img src={product.image_link} alt={product.name} /> : <div className="image-fallback">{product.name?.slice(0, 2)}</div>}
          </div>
          <div>
            <h2>{product.name}</h2>
            <p>{product.description || 'Описание товара пока не заполнено.'}</p>
            <strong>{formatMoney(product.price)}</strong>
          </div>
        </div>

        {drink && (
          <>
            <div className="dialog-section">
              <span>Объем</span>
              <div className="volume-slider">
                {VOLUMES.map((volume) => (
                  <button
                    type="button"
                    className={Number(value.volume) === volume.value ? 'active' : ''}
                    key={volume.value}
                    onClick={() => setValue((state) => ({ ...state, volume: volume.value }))}
                  >
                    {volume.label}
                    {volume.priceDelta > 0 && <small>+ {volume.priceDelta} руб</small>}
                  </button>
                ))}
              </div>
            </div>
            <div className="dialog-section">
              <span>Добавки</span>
              <div className="addon-list">
                {ADDONS.map((addon) => (
                  <button
                    type="button"
                    className={value.addons.includes(addon.id) ? 'active' : ''}
                    key={addon.id}
                    onClick={() => onToggleAddon(addon.id)}
                  >
                    {addon.name}
                    <strong>+ {addon.price} руб</strong>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div className="dialog-actions">
          <div className="qty-control large">
            <button type="button" onClick={() => setValue((state) => ({ ...state, quantity: Math.max(1, state.quantity - 1) }))}>
              <Minus size={15} />
            </button>
            <b>{value.quantity}</b>
            <button type="button" onClick={() => setValue((state) => ({ ...state, quantity: state.quantity + 1 }))}>
              <Plus size={15} />
            </button>
          </div>
          <button className="primary-button" type="button" onClick={onSubmit}>
            Добавить в корзину · {formatMoney(total)}
          </button>
        </div>
      </section>
    </div>
  );
}

function UserProfile({ email, isAdmin, orders, products, loading, onCancel, onGoCatalog }) {
  const stats = useMemo(() => {
    const list = normalizeList(orders);
    return {
      total: list.length,
      active: list.filter((order) => canCancelOrder(order.status || 'PROCESSING')).length,
      completed: list.filter((order) => ['2', 'COMPLETED', 'READY'].includes(String(order.status || '').toUpperCase())).length,
      cancelled: list.filter((order) => ['3', 'CANCELLED', 'CANCELED'].includes(String(order.status || '').toUpperCase())).length,
      sum: list.reduce((acc, order) => acc + Number(order.total || 0), 0),
    };
  }, [orders]);

  return (
    <section className="profile-layout">
      <div className="profile-card">
        <div className="profile-avatar">
          <User size={30} />
        </div>
        <div>
          <span className="eyebrow">Аккаунт</span>
          <h2>{email || 'Пользователь'}</h2>
          <p>{isAdmin ? 'Администратор магазина' : 'Покупатель кофейни'}</p>
        </div>
      </div>

      <div className="profile-stats">
        <div>
          <span>Заказов</span>
          <strong>{stats.total}</strong>
        </div>
        <div>
          <span>Активных</span>
          <strong>{stats.active}</strong>
        </div>
        <div>
          <span>Готовых</span>
          <strong>{stats.completed}</strong>
        </div>
        <div>
          <span>Сумма</span>
          <strong>{formatMoney(stats.sum)}</strong>
        </div>
      </div>

      {loading ? (
        <div className="wide-panel table-loader">Загрузка профиля...</div>
      ) : stats.total ? (
        <OrdersTable
          orders={orders}
          products={products}
          onCancel={onCancel}
          loading={false}
          title="Мои заказы в профиле"
        />
      ) : (
        <div className="wide-panel profile-empty">
          <EmptyState icon={<ClipboardList />} title="Заказов пока нет" text="Когда вы оформите первый заказ, он появится в профиле вместе с составом и статусом." />
          <button type="button" className="primary-button" onClick={onGoCatalog}>
            <Boxes size={18} /> Перейти в каталог
          </button>
        </div>
      )}
    </section>
  );
}

function OrdersTable({ orders, products, onStatusChange, onCancel, loading, title, showUser, admin }) {
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  return (
    <section className="wide-panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        <span className="muted">{orders.length} записей</span>
      </div>
      {loading ? (
        <div className="table-loader">Загрузка заказов...</div>
      ) : !orders.length ? (
        <EmptyState icon={<ClipboardList />} title="Заказов пока нет" text="Новые заказы появятся в этом списке." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Заказ</th>
                {showUser && <th>Пользователь</th>}
                <th>Статус</th>
                <th>Сумма</th>
                <th>Состав</th>
                <th>Создан</th>
                <th>Действия</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const items = normalizeList(order.items);
                const effectiveStatus = order.status || 'PROCESSING';
                const canCancel = canCancelOrder(effectiveStatus);
                return (
                  <tr key={order.id}>
                    <td className="mono">{orderNumber(order.id)}</td>
                    {showUser && <td className="mono">{orderNumber(order.user_id)}</td>}
                    <td>
                      <span className={`status-badge ${statusClass(effectiveStatus)}`}>{statusLabel(effectiveStatus)}</span>
                    </td>
                    <td>{formatMoney(order.total)}</td>
                    <td>
                      <div className="order-items">
                        {items.length ? (
                          items.map((item, index) => {
                            const product = productById.get(itemProductId(item));
                            return (
                              <span key={`${itemProductId(item)}-${index}`}>
                                {product?.name || shortId(itemProductId(item))} × {item.quantity}
                              </span>
                            );
                          })
                        ) : (
                          <span>Состав недоступен</span>
                        )}
                      </div>
                    </td>
                    <td>{formatDate(order.created_at)}</td>
                    <td>
                      {admin ? (
                        <div className="order-actions">
                          <button type="button" onClick={() => onStatusChange(order.id, 'PREPARING')}>
                            Готовится
                          </button>
                          <button type="button" onClick={() => onStatusChange(order.id, 'READY')}>
                            К выдаче
                          </button>
                          <button type="button" className="danger" onClick={() => onStatusChange(order.id, 'CANCELLED')}>
                            Отменить
                          </button>
                        </div>
                      ) : canCancel ? (
                        <button type="button" className="order-cancel" onClick={() => onCancel(order.id)}>
                          Отменить
                        </button>
                      ) : (
                        <span className="muted">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function InventoryAdmin({ products, form, setForm, onSubmit, onDelete }) {
  return (
    <section className="admin-layout">
      <form className="wide-panel form-panel" onSubmit={onSubmit}>
        <h2>Новый товар</h2>
        <div className="form-grid">
          <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Название" required />
          <input value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} placeholder="Категория" required />
          <input type="number" value={form.price} onChange={(event) => setForm({ ...form, price: Number(event.target.value) })} placeholder="Цена" required />
          <input type="number" value={form.volume} onChange={(event) => setForm({ ...form, volume: Number(event.target.value) })} placeholder="Объем" required />
          <input type="number" value={form.quantity_in_stock} onChange={(event) => setForm({ ...form, quantity_in_stock: Number(event.target.value) })} placeholder="Остаток" />
          <label className="file-input">
            <Upload size={17} />
            <span>{form.image ? form.image.name : 'Выберите изображение'}</span>
            <input type="file" accept="image/*" onChange={(event) => setForm({ ...form, image: event.target.files?.[0] || null })} />
          </label>
        </div>
        <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Описание" />
        <button className="primary-button" type="submit">
          <Upload size={18} /> Добавить товар
        </button>
      </form>
      <div className="wide-panel">
        <h2>Склад</h2>
        <div className="inventory-list">
          {products.map((product) => (
            <div className="inventory-row" key={product.id}>
              <div>
                <strong>{product.name}</strong>
                <span>{product.category} · {formatMoney(product.price)} · {product.quantity_in_stock} шт.</span>
              </div>
              <button className="danger-button" onClick={() => onDelete(product.id)} title="Удалить">
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function AuthPanel({ mode, setMode, form, setForm, onSubmit }) {
  return (
    <section className="auth-layout">
      <form className="auth-panel" onSubmit={onSubmit}>
        <div className="auth-switch">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            <LogIn size={17} /> Вход
          </button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>
            <UserPlus size={17} /> Регистрация
          </button>
        </div>
        <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="email@example.com" required />
        <input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="Пароль" minLength={5} required />
        <button className="primary-button full" type="submit">
          {mode === 'login' ? <LogIn size={18} /> : <UserPlus size={18} />}
          {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
        </button>
      </form>
    </section>
  );
}

function EmptyState({ icon, title, text }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="product-grid">
      {Array.from({ length: 6 }).map((_, index) => (
        <div className="product-card skeleton" key={index} />
      ))}
    </div>
  );
}

function shortId(id) {
  if (!id) return '-';
  return `${String(id).slice(0, 8)}...`;
}

function orderNumber(id) {
  if (!id) return '-';
  const clean = String(id).replace(/-/g, '').toUpperCase();
  return `№ ${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

function formatDate(value) {
  if (!value) return '-';
  const dateValue = value.seconds ? new Date(Number(value.seconds) * 1000) : new Date(value);
  if (Number.isNaN(dateValue.getTime())) return '-';
  return dateValue.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

createRoot(document.getElementById('root')).render(<App />);
