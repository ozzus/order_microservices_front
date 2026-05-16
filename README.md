# Order Console Frontend

React/Vite frontend for `order_microservices`.

## Run

```bash
npm install
npm run dev -- --port 5173
```

Default API base URL:

```text
http://localhost:8080/api/v1
```

Override it with:

```bash
VITE_API_BASE_URL=http://localhost:8080/api/v1 npm run dev
```

The app includes auth, catalog, cart checkout, user orders, admin orders, and basic inventory controls.
