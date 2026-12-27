# Run a store

One server runs one store: `compose.yaml` starts the apps, the database, Redis and Caddy, and two tools if you want them: the uptime checks and the backups.

## Put it online

The server needs Docker with Compose, Git and Node.js 22.23.4 or later.

1. Point the two names of the store to the server: the store and the admin. Open ports 80 and 443 only.
2. Clone the repository of the store on the server, then:

```sh
./moduler deploy
```

`./moduler` holds every command of the store, and `./moduler --help` lists them. The first time on a server, it downloads the few packages that it needs. If the shell answers "Permission denied", type `node moduler deploy`.

| Choice | What happens |
|---|---|
| Deploy with the existing `.env` | The database is kept, or created. When it is empty, a backup can be restored; without one, it asks for the store, its company, its modules and the first operator |
| Change the configuration | Changes `.env` one section at a time, then applies it. The data stays. The [settings and the modules of the store](settings.md) are in its admin |
| Create a new store | Asks for the domains, the database, the tools, the main language, the company, the [modules](modules.md) and the first operator. On a server that already has a store, it saves `.env` and all the data in `.store/backups`, asks for the address of that store, then replaces both |

3. Sign in on the admin's address and set up a second factor in your profile. Keep the recovery codes.
4. Go on in the admin: [payments, emails and who ships the orders](open-a-store.md#2-make-it-yours).

Caddy gets the TLS certificates by itself. `.env` holds every secret of the store: keep a copy in a password manager. The password of the operator is not in it.

**Do not lose `MODULER_ENCRYPTION_KEY` or `RESTIC_PASSWORD`.** Without the first, the store loses the keys of its modules, the second factor of the operators and the secret of the webhooks. Without the second, no nightly backup can be read.

### Without questions

`./moduler deploy --no-questions` takes the answers from environment variables: every variable of `.env.example`, in the store and in its modules, and those below. It stops and names the one that is missing.

| Variable | Value |
|---|---|
| `MODULER_ACTION` | `deploy` (default), `configure` or `create` |
| `MODULER_STORE_NAME`, `MODULER_SUPPORT_EMAIL` | The name of a new store, and the email customers write to |
| `MODULER_COMPANY_NAME`, `MODULER_COMPANY_ADDRESS`, `MODULER_COMPANY_COUNTRY` | Its company, which the legal pages show. The country has two letters, such as `fr` |
| `MODULER_LANGUAGE` | Its main language, such as `fr` or `fr-BE` |
| `MODULER_MODULES` | The modules to install, such as `module-payment-stripe,module-email-smtp`; none by default |
| `MODULER_OPERATOR_EMAIL`, `MODULER_OPERATOR_PASSWORD` | The first operator |
| `MODULER_RESTORE` | For an empty database: `latest`, or a folder of `.store/backups` |
| `MODULER_DELETE_DATA` | For `./moduler remove`: `keep` (default) or `delete` |
| `MODULER_REPLACE_STORE` | The address of the store whose data is deleted (`STORE_ADDRESS`) |

### With a database of your own

Set `DATABASE_URL`, in `.env` or in the questions of `./moduler deploy`. Empty, the store uses the PostgreSQL that runs next to it in Docker. The nightly backup covers both.

The server of the database must accept connections from this one. End the address with `?sslmode=require` to encrypt them. The certificate of that server is not checked, so prefer the private network of your provider when it has one. `localhost` cannot work here: for a container, it is the container itself.

## Update

```sh
./moduler update
```

It saves the database, moves to the last commit of the main branch, gets the images, updates the database, and starts the store. When the new version does not answer, the previous one comes back, with its images and its settings. The database keeps the changes: every version of Moduler works with the database of the next one. The last three of these backups stay on the server.

The themes and the modules that npm gave to this server stay, and so do their versions. One that does not go with the new version of the store is updated with it; when it has no such version, the update stops and nothing changes.

### Modules from the admin

At the bottom of **Configuration**, **Modules**, an owner can search the themes and the modules of Moduler, install them, update them, remove them with or without their data, and [add one from a file](modules.md#from-another-author). A small program does the work on the server, because the admin never controls it. To start it with the server:

```sh
mkdir -p ~/.config/systemd/user
cp infra/installer/store-installer@.service ~/.config/systemd/user/
systemctl --user enable --now "store-installer@$(systemd-escape --path "$PWD").service"
loginctl enable-linger
```

Run them from the folder of the store, as the user who deploys it. `./moduler installer` starts it by hand. Without this program, use [the commands](modules.md#add-update-or-remove-a-module) on the server.

- By name, it installs only the packages of `@modulerjs` whose signature npm confirms. A file that an owner adds has no signature: it is checked, but nobody vouches for its code. The activity log keeps who asked, and the SHA-256 of the file.
- It saves the data, then builds the new version while the store runs. If the build fails, nothing changes. The store then does not answer for the time it takes to start, less than a minute. If the new version does not start, the previous one comes back.
- It asks npm for the new versions every night, an hour after `BACKUP_AT`, and when it starts. **Check now** asks at once.
- **Automatic updates**, off by default, installs these versions right after, for the modules and for the themes of npm, never for those that came from a file. A major version waits for your click, and one that you changed is left as it is. When an update fails, the previous version comes back and the operators get an alert in the admin and by email.
- The list and this switch are in `.store/installer`. On another server, turn the switch on again.

### Updates from GitHub

The normal way is to run `./moduler update` on the server, which builds the store. GitHub can also test each change of the main branch, build its images and update the server:

1. On the server, allow a key that can only do this: start an update, to a commit of the main branch. The line goes in `~/.ssh/authorized_keys`, with the folder of your store:

```
restrict,command="/srv/store/moduler update \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 AAAA…
```

2. On GitHub, create the environment `production` with these secrets, and a required reviewer if you want to approve each update:

| Secret | Value |
|---|---|
| `DEPLOY_HOST`, `DEPLOY_USER` | The server, and its user |
| `DEPLOY_KEY` | The private part of the key |
| `DEPLOY_KNOWN_HOSTS` | What `ssh-keyscan <server>` prints, checked against the server's own key |

3. Set the variable `DEPLOY` of the repository to `true`.
4. Put the modules and the theme in the repository: delete the `.gitignore` in the folder of each one, then commit `local/`. GitHub builds the store with what is there, and nothing can be installed on the server or from the admin. Without any theme there, it takes the last Linen.
5. On the server, set `IMAGE_PREFIX=ghcr.io/<owner>/<repository>` in `.env`, in lower case. If the images are private, run `docker login ghcr.io` once, with a token that can only read packages.

The images are for x86-64 servers. On an ARM server, leave `IMAGE_PREFIX` empty: it builds its own, with its own modules.

## Fast pages

The storefront keeps each page it draws, and gives it to the next visitors.

| What changes | What is drawn again |
|---|---|
| A product or one of its variants, in the admin | Its page, the bundles that hold it, the lists (home, categories, sitemap), and the products that suggest others of its category |
| More than 50 products together, an import, a category, a sale, a translation | The whole catalog, once |
| A setting | Every page |
| A page or a picture of the editor | The pages of the editor, the menus and the footer |
| The stock alone | Nothing: the page of a product asks for the stock of now when it opens. If that fails, it shows the one it was drawn with, and the cart checks it again |

Without any change, a page is drawn again after 5 minutes. A product that leaves a category can stay among the suggestions of its former neighbours for that time.

At the end of `./moduler deploy`, `update` and `restore`, the store opens its home page, its categories and its 50 best-selling products of the last 90 days in every language, 4 at a time and for 2 minutes at most, so that no visitor waits for them. If that fails, the deployment goes on.

### With a CDN

You do not need one. It helps when your visitors are far from the server. The store then empties its cache by itself: the pages of a product that changed, or all the pages of the store after a deployment, an import or a setting. The other sites of the same account keep theirs.

Moduler has modules for Cloudflare, Fastly and Amazon CloudFront; [another CDN](modules.md#cdn) needs its own. When a purge fails for good, the log of the storefront says so, and the page is at most 10 minutes old. The suggestions on other products and the lists inside articles are not purged after the change of one product: they follow within 10 minutes.

| | Cloudflare | Fastly | CloudFront |
|---|---|---|---|
| A product changes | Only its pages are forgotten | Only its pages are forgotten | Every page is forgotten |
| Limit | 5 purges a minute on the free plan | 100,000 purges an hour | 1,000 a month are free, then $0.005 each |

Each CDN is tested against simulated answers. Before you open the store, change a product and check its page through the CDN.

The CDN is set in two places:

1. On the server, `./moduler deploy`, **Change the configuration**, **CDN**. Caddy then reads the address of each visitor from this CDN, and only from its networks. It is `CDN` in `.env`.
2. In the admin, **Configuration**, **Modules**, with its account. The store then empties its cache.

#### Cloudflare

1. While the domain of the store is **DNS only** at Cloudflare, deploy the store, so that Caddy gets its certificate.
2. Create an API token with the permission **Cache Purge**, on this zone only. The module **Cloudflare** asks for it, with the id of the zone.
3. In **SSL/TLS**, choose **Full (strict)**. Leave **Always Use HTTPS** off: Caddy does it, and renews its certificate through port 80.
4. Cloudflare does not keep pages by default. In **Caching**, **Cache Rules**, create a rule with this expression, with your domain:

```
(http.host eq "shop.example.com" and http.request.uri.path ne "/"
 and not starts_with(http.request.uri.path, "/api/")
 and not http.request.uri.path contains "/cart"
 and not http.request.uri.path contains "/checkout"
 and not http.request.uri.path contains "/account"
 and not http.request.uri.path contains "/order-"
 and not http.request.uri.path contains "/withdrawal"
 and not http.request.uri.path contains "/subscription"
 and not http.request.uri.path contains "/review"
 and not http.request.uri.path contains "/privacy-request"
 and not http.request.uri.path contains "/affiliates")
```

| Setting of the rule | Value |
|---|---|
| Cache eligibility | Eligible for cache |
| Edge TTL | Use cache-control header if present, bypass cache if not |
| Browser TTL | Respect origin TTL |

5. Turn the proxy on for the domain of the store.

- `/` is left out because it sends each visitor to their own language. The admin has another domain, so the rule does not touch it.
- **Never choose "Ignore cache-control header"**: Cloudflare could then give the page of one visitor to another.
- Caddy then reads the address of a visitor from Cloudflare, and only from its networks. Otherwise, the limits on repeated requests would count all visitors as one. The networks are in `infra/caddy/visitors/cloudflare.caddy`; compare them with [Cloudflare's list](https://www.cloudflare.com/ips/) once a year.
- The free plan accepts 5 purges a minute. The store waits and tries again, and joins the changes that come meanwhile.

#### Fastly

1. Deploy the store while its domain points to the server, so that Caddy gets its certificate.
2. Create a service for the domain, with the address of the server as its host, on port 443. Write the domain of the store as the **certificate hostname** and the **SNI hostname**. Let Fastly get a certificate for the domain.
3. Create an API token for this service only, with the scope `purge_select`. The module **Fastly** asks for it, with the id of the service.
4. Point the domain of the store to Fastly.

- Add no rule that sets the time a page is kept: Fastly reads it from the pages, and passes those of one visitor.
- The storefront writes the labels of each page in `Surrogate-Key`, and Fastly removes them before the visitor.
- Caddy reads the address of a visitor at the end of `X-Forwarded-For`, from the networks of Fastly only. They are in `infra/caddy/visitors/fastly.caddy`; compare them with [Fastly's list](https://api.fastly.com/public-ip-list) once a year.

#### Amazon CloudFront

1. Deploy the store while its domain points to the server, so that Caddy gets its certificate.
2. Give the server a second name, such as `origin.example.com`: CloudFront needs one that does not lead back to itself.
3. In ACM, in the region `us-east-1`, request a certificate for the domain of the store.
4. Create a **cache policy**:

| Setting | Value |
|---|---|
| Minimum TTL, default TTL | 0 |
| Maximum TTL | 31536000 |
| Headers, cookies | None |
| Query strings | All |
| Compression | Gzip and Brotli |

5. Create the distribution:

| Setting | Value |
|---|---|
| Alternate domain name, certificate | The domain of the store, and the certificate of step 3 |
| Origin | The name of step 2, with **Match viewer** as its protocol |
| Allowed methods | All, from `GET` to `DELETE` |
| Viewer protocol policy | HTTP and HTTPS: Caddy redirects to HTTPS, and renews its certificate through port 80 |
| Cache policy | The one of step 4 |
| Origin request policy | `AllViewer` |

6. Create an IAM user that may only do `cloudfront:CreateInvalidation` on `arn:aws:cloudfront::<account>:distribution/<id>`. The module **Amazon CloudFront** asks for the id of the distribution and the keys of this user.
7. Point the domain of the store to the distribution.

- **Never raise the minimum TTL above 0**: CloudFront could then give the page of one visitor to another.
- Each change forgets every page with one path, `/*`. CloudFront bills each path, and one product is in many pages. The changes that come together make one invalidation.
- Caddy reads the address of a visitor at the end of `X-Forwarded-For`, from the networks of CloudFront only. They are in `infra/caddy/visitors/cloudfront.caddy`; compare them with [Amazon's list](https://ip-ranges.amazonaws.com/ip-ranges.json) every few months.

## Backups

With the `backup` tool, the database, the uploaded files, the themes and the modules are sent every night to `RESTIC_REPOSITORY`, encrypted. Choose a place outside the server. The last backup is restored and checked on the first of each month.

| Variable | Default | Use |
|---|---|---|
| `BACKUP_AT` | `02:30` | Time of the backup, in UTC |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | 14, 8, 12 | How many backups are kept |

| Command | Use |
|---|---|
| `docker compose exec backup backup now` | A backup outside the server, now |
| `docker compose exec backup backup test` | Restores the last one apart, and counts its orders |
| `./moduler backup` | A copy of `.env` and the data in `.store/backups`, on this server. It is not encrypted |
| `./moduler restore latest` | Puts back the last nightly backup |
| `./moduler restore <folder>` | Puts back a folder of `.store/backups` |

To move only the products, the pages and the customers, see [Import and export](import-export.md).

A restoration saves the current data first, then asks for the name of the store.

To move to another server, copy `.env` there, run `./moduler deploy` and choose the last nightly backup. The themes and the modules that this server lacks come back with it: they are not in the repository. One that no longer goes with the store is updated.

The servers of your analytics and marketing tools are not in these backups: they are yours to save. With an S3 bucket, turn on its versioning: its files are not in the backups.

## Watch

- **Uptime.** The `monitoring` profile checks the storefront, the backend, the callbacks and the nightly backup, and emails `ALERT_TO`. It has an SMTP account of its own, `ALERT_SMTP_…`, because it must work when the store does not. Its page is not public: `ssh -L 8080:localhost:8080 <server>`, then <http://localhost:8080>.
- **Errors.** Set `SENTRY_DSN` to send the errors to Sentry or a compatible tool. Personal data is removed first.
- **Alerts of the store.** An order that cannot reach the supplier, a rate that jumps or a margin that falls appears in the admin's notifications, and by email once the store sends emails.
- **Logs.** `docker compose logs backend worker`. They hold no personal data. To keep them 30 days, set `LOG_DRIVER=journald` in `.env` and `MaxRetentionSec=30day` in `/etc/systemd/journald.conf`.

## Operators

Owners invite the others in **Configuration**, **Accounts**. The person gets an email, chooses a password, then sets up a second factor.

| Role | Can do |
|---|---|
| Owner | Everything |
| Manager | Everything, except the configuration |
| Support | Orders and customers. Products, stock and promotions can be read, because the screens of an order need them |

- The server checks the role at each request, so a change works at once. Medusa's menu shows the same entries to everybody: a page that a role cannot open says so.
- The store always keeps one owner at least.
- Without emails, the invitation cannot be sent. Create an owner from the server instead, as below.
- A forgotten password: the sign-in page of the admin sends a link, once the store sends emails.
- A lost second factor: use a recovery code. Without one, an owner removes the account and invites the person again. For the last owner, create another one on the server, sign in with it, and remove the first:

```sh
OPERATOR_EMAIL=new@example.com OPERATOR_PASSWORD=… docker compose run --rm -e OPERATOR_EMAIL -e OPERATOR_PASSWORD migrate medusa exec ./src/scripts/operator.js
```

`medusa user` creates an account without a role, which the admin refuses.

### Who did what

- **Activity log**: every change made in the admin, in the screens of Moduler and of Medusa, with its author, and those that were refused. It names the fields that changed. Values are kept only when they are about nobody.
- **Accounts**, **Sign-ins**: the sign-ins of operators, customers and affiliates, and the attempts that failed, with the address and the browser.

Nobody can change these logs, not even an owner. They are deleted after a year and after 6 months; both periods are in **Store settings**, **How long data is kept**.

### Repeated attempts

After 5 failures, each new attempt waits longer: 5 seconds at first, 15 minutes at most. The count starts again after an hour without a failure. Failures are counted per address and per email. An email never locks an account: when the failures on it come from many addresses, answers are only slower, by 10 seconds at most, so nobody can keep an operator out.

## How long data is kept

A job deletes expired data every night. The periods are in the admin, under **Store settings**, **How long data is kept**.

Orders are kept until you decide otherwise. To delete them at the end of their legal retention, give the number of years there and tick **Delete old orders for good, every night**.

An order goes that many full years after its last change, with its payments, returns, withdrawals, reviews and supplier orders. The guest customer behind it goes too when nothing else refers to them. Commissions stay. **A deleted order cannot be brought back, except from a backup**: check the period of your country with an accountant first. Ten years is the French rule for accounting records.

## Pictures and exports

Without a bucket, uploaded pictures stay on the server and the storefront serves them. The exports of Medusa's admin need a private place: set the `S3_*` variables before you use them.

## Limits

| Limit | What to do |
|---|---|
| The menu of the admin does not hide what a role cannot open | The pages say it, and the server refuses |
| The rate limiter counts in one process | Run one `backend`, or limit the requests in Caddy |
| The storefront keeps its pages in one process | Run one `storefront`: another one would not hear of the changes |
| Visitors behind one address share a limit | Raise **Requests a minute from one address** in **Store settings**, **Security**. Two runs of `store-testkit` on the same store within a minute also reach it |
| `store-testkit`, on a store of yours, cannot find an order any more after a few runs | Each run gives a wrong email on purpose, and an address that fails too often must wait. Wait an hour, or empty the table `sign_in_throttle` of the test database |
| The sandbox supplier lives in the memory of one process | Use it in development only |
| Several stores never share a stack | Run one server or one Compose project per store |
