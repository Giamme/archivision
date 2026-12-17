import ael
import ael.impl
import ael.ref

ael.Requirement("no_oversell") {
    title = "No overselling"
    statement = "A checkout succeeds only when every line of the order has stock reserved for it."
}

ael.Decision("ui_through_domain") {
    title = "The web app goes through the domain packages"
    statement = "Pages, components, actions and routes reach the database only through the auth, catalog, orders and payments packages."
    rationale = "Each package guards the rules of its own tables. A page that reads the database client skips them."
    governs = [ref.component("web")]
    rejected_alternatives = { prisma_in_pages = "Queries in pages are quick to write, and then stock and price rules live in two places." }
}

ael.Component("web") {
    title = "Web app"
    statement = "The Next.js storefront and back office that customers and staff use."
}

ael.Component("web_pages") {
    title = "Pages"
    statement = "Renders the storefront, account and back-office pages."
    parent = ref.component("web")
    uses = [ael.Use(ref.component("web_components")) { purpose = "Calls the functions web_components exports." }, ael.Use(ref.component("web_actions")) { purpose = "Calls the functions web_actions exports." }, ael.Use(ref.component("web_lib")) { purpose = "Calls the functions web_lib exports." }, ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }, ael.Use(ref.component("orders")) { purpose = "Calls the functions orders exports." }, ael.Use(ref.component("payments")) { purpose = "Calls the functions payments exports." }, ael.Use(ref.component("auth")) { purpose = "Calls the functions auth exports." }]
    forbids = [ael.Forbid(ref.component("db")) { per = [ref.decision("ui_through_domain")] }]
}

impl.Bind(ref.component("web_pages")) {
    owns = [impl.glob("apps/web/src/app/account/**"), impl.glob("apps/web/src/app/admin/**"), impl.glob("apps/web/src/app/cart/**"), impl.glob("apps/web/src/app/categories/**"), impl.glob("apps/web/src/app/checkout/**"), impl.glob("apps/web/src/app/products/**"), impl.glob("apps/web/src/app/search/**"), impl.glob("apps/web/src/app/sign-in/page.tsx"), impl.glob("apps/web/src/app/sign-in/check-email/**"), impl.glob("apps/web/src/app/layout.tsx"), impl.glob("apps/web/src/app/page.tsx")]
}

ael.Component("web_components") {
    title = "Components"
    statement = "Holds the React components the pages are built from."
    parent = ref.component("web")
    uses = [ael.Use(ref.component("web_actions")) { purpose = "Calls the functions web_actions exports." }, ael.Use(ref.component("web_lib")) { purpose = "Calls the functions web_lib exports." }, ael.Use(ref.component("orders")) { purpose = "Calls the functions orders exports." }, ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }]
    forbids = [ael.Forbid(ref.component("db")) { per = [ref.decision("ui_through_domain")] }]
}

impl.Bind(ref.component("web_components")) {
    owns = [impl.glob("apps/web/src/components/**")]
}

ael.Component("web_actions") {
    title = "Server actions"
    statement = "Receives form posts from the pages and calls the domain packages."
    parent = ref.component("web")
    uses = [ael.Use(ref.component("web_lib")) { purpose = "Calls the functions web_lib exports." }, ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }, ael.Use(ref.component("orders")) { purpose = "Calls the functions orders exports." }, ael.Use(ref.component("payments")) { purpose = "Calls the functions payments exports." }, ael.Use(ref.component("auth")) { purpose = "Calls the functions auth exports." }, ael.Use(ref.component("events")) { purpose = "Calls the functions events exports." }]
    forbids = [ael.Forbid(ref.component("db")) { per = [ref.decision("ui_through_domain")] }]
}

impl.Bind(ref.component("web_actions")) {
    owns = [impl.glob("apps/web/src/app/actions/**")]
}

ael.Component("web_api") {
    title = "API routes"
    statement = "Serves the HTTP routes, the Stripe webhook and the middleware."
    parent = ref.component("web")
    uses = [ael.Use(ref.component("web_lib")) { purpose = "Calls the functions web_lib exports." }, ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }, ael.Use(ref.component("orders")) { purpose = "Calls the functions orders exports." }, ael.Use(ref.component("payments")) { purpose = "Calls the functions payments exports." }, ael.Use(ref.component("auth")) { purpose = "Calls the functions auth exports." }]
    forbids = [ael.Forbid(ref.component("db")) { per = [ref.decision("ui_through_domain")] }]
}

impl.Bind(ref.component("web_api")) {
    owns = [impl.glob("apps/web/src/app/api/**"), impl.glob("apps/web/src/app/sign-in/verify/**"), impl.glob("apps/web/src/middleware.ts")]
}

ael.Component("web_lib") {
    title = "Web helpers"
    statement = "Holds the checkout, cart cookie, customer and formatting helpers of the web app."
    parent = ref.component("web")
    uses = [ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }, ael.Use(ref.component("orders")) { purpose = "Calls the functions orders exports." }, ael.Use(ref.component("payments")) { purpose = "Calls the functions payments exports." }, ael.Use(ref.component("auth")) { purpose = "Calls the functions auth exports." }]
    forbids = [ael.Forbid(ref.component("db")) { per = [ref.decision("ui_through_domain")] }]
}

impl.Bind(ref.component("web_lib")) {
    owns = [impl.glob("apps/web/src/lib/**")]
}

ael.Component("auth") {
    title = "Auth"
    statement = "Signs customers in by magic link and staff by SSO, and keeps their sessions."
    uses = [ael.Use(ref.component("db")) { purpose = "Calls the functions db exports." }]
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("auth")) {
    owns = [impl.glob("packages/auth/src/**")]
}

ael.Component("catalog") {
    title = "Catalog"
    statement = "Owns products, categories and stock, and reserves stock for a checkout."
    satisfies = [ref.requirement("no_oversell")]
    uses = [ael.Use(ref.component("db")) { purpose = "Calls the functions db exports." }, ael.Use(ref.component("events")) { purpose = "Calls the functions events exports." }]
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("orders")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("catalog")) {
    owns = [impl.glob("packages/catalog/src/**")]
}

ael.Component("orders") {
    title = "Orders"
    statement = "Prices a cart, receives an order, reserves its stock and confirms it once paid."
    uses = [ael.Use(ref.component("db")) { purpose = "Calls the functions db exports." }, ael.Use(ref.component("events")) { purpose = "Calls the functions events exports." }, ael.Use(ref.component("catalog")) { purpose = "Calls the functions catalog exports." }]
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("payments")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("orders")) {
    owns = [impl.glob("packages/orders/src/**")]
}

ael.Component("payments") {
    title = "Payments"
    statement = "Creates Stripe payment intents, handles the webhook and issues refunds."
    uses = [ael.Use(ref.component("db")) { purpose = "Calls the functions db exports." }, ael.Use(ref.component("events")) { purpose = "Calls the functions events exports." }]
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("payments")) {
    owns = [impl.glob("packages/payments/src/**")]
}

ael.Component("db") {
    title = "Database client"
    statement = "Exposes the Prisma client and the generated model types."
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("orders")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("catalog")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("payments")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("auth")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("events")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("db")) {
    owns = [impl.glob("packages/db/src/**")]
}

ael.Component("events") {
    title = "Event bus"
    statement = "Publishes and subscribes to the shop's events over NATS."
    forbids = [ael.Forbid(ref.component("web")) { reason = "Lower layers never import the layers above them or their siblings' internals." }, ael.Forbid(ref.component("db")) { reason = "Lower layers never import the layers above them or their siblings' internals." }]
}

impl.Bind(ref.component("events")) {
    owns = [impl.glob("packages/events/src/**")]
}

ael.Component("fulfilment") {
    title = "Fulfilment"
    statement = "Lambda service that buys shipping labels and tracks parcels for paid orders."
}

impl.Bind(ref.component("fulfilment")) {
    owns = [impl.glob("services/fulfilment/*.py")]
}

ael.Component("notifier") {
    title = "Notifier"
    statement = "Lambda service that emails customers when an order changes."
}

impl.Bind(ref.component("notifier")) {
    owns = [impl.glob("services/notifier/*.py")]
}

ael.State(ref.component("orders"), "orders") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    title = "Orders"
    statement = "Postgres tables: Order, OrderLine, Checkout, Address, Discount, Price, PriceList."
}

ael.State(ref.component("catalog"), "stock") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    title = "Catalog and stock"
    statement = "Postgres tables: Product, Variant, Category, Stock."
}

ael.State(ref.component("auth"), "sessions") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    title = "Users and sessions"
    statement = "Postgres tables: User, Session, VerificationToken, StaffMember."
}

ael.State(ref.component("payments"), "payments") {
    form = "store"
    persistence = "disk"
    access = "owner_only"
    title = "Payments and refunds"
    statement = "Postgres tables: Payment, Refund."
}

ael.Operation(ref.component("web_actions"), "start_checkout") {
    title = "Start checkout"
    statement = "Validates the checkout form and begins a checkout for the cart."
    calls = [ref.component("web_lib").operation("begin_checkout")]
}

impl.Bind(ref.component("web_actions").operation("start_checkout")) {
    code = [impl.symbol("startCheckout", file="apps/web/src/app/actions/checkout.ts")]
}

ael.Operation(ref.component("web_lib"), "begin_checkout") {
    title = "Begin checkout"
    statement = "Prices the cart and hands the order to the orders package."
    calls = [ref.component("orders").operation("receive_order")]
}

impl.Bind(ref.component("web_lib").operation("begin_checkout")) {
    code = [impl.symbol("beginCheckout", file="apps/web/src/lib/checkout.ts")]
}

ael.Operation(ref.component("orders"), "receive_order") {
    title = "Receive order"
    statement = "Validates an order and stores it with its lines before reserving stock."
    calls = [ref.component("orders").operation("reserve_order")]
    writes = [ref.component("orders").state("orders")]
}

impl.Bind(ref.component("orders").operation("receive_order")) {
    code = [impl.symbol("receiveOrder", file="packages/orders/src/receive.ts")]
}

ael.Operation(ref.component("orders"), "reserve_order") {
    title = "Reserve order"
    statement = "Holds the stock of every line of an order for a few minutes."
    calls = [ref.component("catalog").operation("reserve_stock")]
    writes = [ref.component("orders").state("orders")]
}

impl.Bind(ref.component("orders").operation("reserve_order")) {
    code = [impl.symbol("reserveOrder", file="packages/orders/src/reserve.ts")]
}

ael.Operation(ref.component("catalog"), "reserve_stock") {
    title = "Reserve stock"
    statement = "Reserves every line or none, and refuses when one line is short."
    writes = [ref.component("catalog").state("stock")]
}

impl.Bind(ref.component("catalog").operation("reserve_stock")) {
    code = [impl.symbol("reserveStock", file="packages/catalog/src/stock.ts")]
}

ael.Flow("checkout") {
    mode = "pipeline"
    title = "Checkout"
    statement = "From the checkout form to the stock reserved for the order."
    trigger = ref.component("web_actions").operation("start_checkout")
    satisfies = [ref.requirement("no_oversell")]
    steps = [
        ael.Step(ref.component("web_actions").operation("start_checkout")) { action = "Validates the checkout form and begins a checkout for the cart." }
        ael.Step(ref.component("web_lib").operation("begin_checkout")) { action = "Prices the cart and hands the order to the orders package." }
        ael.Step(ref.component("orders").operation("receive_order")) { action = "Validates an order and stores it with its lines before reserving stock." }
        ael.Step(ref.component("orders").operation("reserve_order")) { action = "Holds the stock of every line of an order for a few minutes." }
        ael.Step(ref.component("catalog").operation("reserve_stock")) { action = "Reserves every line or none, and refuses when one line is short." }
    ]
}

impl.Bind(ref.requirement("no_oversell")) {
    verified_by = [impl.file("packages/catalog/tests/stock.test.ts", purpose = "Reserves a short line and expects the whole checkout to be refused.")]
}
