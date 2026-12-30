---
title: "Cookie Consent and Web Analytics Without Touching Your App"
date: 2026-12-30
categories:
  - Cloudflare
tags:
  - cloudflare
  - zaraz
  - web-analytics
  - privacy
---

I write a lot of side projects and every single one of them is routed through Cloudflare.  After the [PHP2Shell exploit](https://radar.cloudflare.com/zero-wire/php2shell) and the follow-on tsunami of exploits in major software, I decided even my side projects needed protection and monitoring.  Cloudflare's Free plan neatly handles the protection side of things.  Let's face it - my side projects are not going to be a target of state actors!  With security covered (and everything behind the landing page locked down with Cloudflare Access), what I really want from monitoring is basic web analytics: who is visiting the public home page and how it performs.  However, even basic web analytics means dealing with cookie consent laws.

![Configuring Cloudflare Cookie Consent and Web Analytics](/assets/images/2026/Dec30-banner.jpg)

I do have my own requirements.  I don't want to change every single application to integrate a cookie consent library.  They exist, but that seems a little too much and takes away from the side project.  Also, I might forget when I am building the side project.  So it has to be injected at the edge.  Fortunately, Cloudflare can handle this, although it takes a few steps to wire up.  The two products you need to be aware of are [Cloudflare Zaraz] and [Cloudflare Web Analytics] (Real User Monitoring, or RUM).

It doesn't matter whether your sites are hosted on a remote origin like AWS or Azure, or built on the Cloudflare Developer Platform like mine are.  The mechanism works the same way, it runs on the Cloudflare Free plan, and a single zone-level setup covers every site and subdomain under your domain at once.  Since I'm already using Cloudflare for all my sites, this seems like a no-brainer quick addition.  The process took me about 15 minutes from beginning to end.

## Plan requirements and limits

Everything in this setup runs on the **Cloudflare Free** zone plan with no paid add-ons required.  Higher plans or add-ons only come into play if your traffic exceeds the Free-tier quotas or if you want optional enterprise features.

| Capability | Free plan? | Free-tier allowance | What requires a paid plan / add-on |
| --- | --- | --- | --- |
| **[Cloudflare Web Analytics (RUM)][Web Analytics limits]** | Yes | Unlimited proxied sites (10 non-proxied sites); 6-month retention (7 days unsampled, then ~10% adaptive sampling) | **Web Analytics Rules** require Pro+ (0 on Free; Pro: 5, Business: 20, Enterprise: 100) — **not needed** here because Zaraz + Configuration Rules handle path scoping. |
| **[Cloudflare Zaraz][Zaraz pricing]** | Yes | All Zaraz features and tools included; **1,000,000 Zaraz Events/month** per account | **Zaraz Paid** ($5/month per additional 1,000,000 events) if monthly events exceed 1M. |
| **[Zone Configuration Rules][Configuration Rules]** | Yes | **10 Configuration Rules** per zone (this setup uses 1 rule to limit what is collected) | Higher rule quotas require Pro (25), Business (50), or Enterprise (300). |

There's a nice architectural bonus here, too.  Because every demo lives on a subdomain of a single proxied zone (for example, `demo1.example.com`, `demo2.example.com`), they all share one Web Analytics site and one Zaraz configuration.  You don't burn through the 10-site limit on non-proxied Web Analytics sites, and every new subdomain you spin up inherits consent and analytics automatically.

## The one thing your app still needs: `/privacy`

Zaraz handles the consent modal, stores the visitor's preference, holds back the Web Analytics beacon until the visitor opts in, and gives returning visitors a button to change or withdraw their choice.  What it can't write for you is your privacy notice. You still need to publish a `/privacy` page with the right information on it. The consent modal links straight to it.  (I am a developer, not a lawyer, so double-check the exact disclosures required for your jurisdiction and application.)  At a minimum, your `/privacy` page should clearly explain:

- **Who is responsible for the data** (the data controller) and how visitors can contact you.
- **What analytics data is collected** if they opt in — aggregate visits, referrers, browser types, and Core Web Vitals via Cloudflare Web Analytics — why you collect it, and whether it is ever sold or shared.
- **What cookies are set**, including the `zaraz-consent` preference cookie that records the visitor's choice, plus any strictly necessary cookies your site or platform sets.  Note that Zaraz scopes `zaraz-consent` to your apex domain by default, meaning a single consent choice applies across subdomains in that zone; be transparent about that on `/privacy`.
- **How visitors can change or withdraw consent** at any time via the persistent **Privacy & cookie settings** button.

Your `/privacy` page can be pure static HTML and CSS with zero JavaScript.  We'll exclude `/privacy` from Zaraz injection later on so visitors can read your privacy notice without being monitored.

## Setting up Web Analytics and consent via Zaraz

This is a one-time setup in the [Cloudflare dashboard](https://dash.cloudflare.com/) on your apex zone (the domain that covers all of your sites or demo subdomains).

> **Note:** The Cloudflare dashboard changes on a regular basis, and this article doesn't.  The actual options used as of December 30th, 2026 are shown in this walkthrough.  If you don't see the exact path, use the dashboard search facilities to find the capabilities you are trying to set.

### 1. Enable the Preview & Publish workflow

Zaraz can either publish immediately or allow you to do several changes at once and then publish.  I'm choosing the latter mode, which is called "Preview & Publish", so I can review draft changes instead of pushing half-finished consent settings live:

1. Open the Cloudflare dashboard and select your account.
2. Go to **Delivery & performance** > **Web tag management** and select your apex zone.
3. Under **History**, enable **Preview & Publish Workflow**.

### 2. Add Cloudflare Real User Monitoring (RUM)

RUM is a small piece of JavaScript (called a beacon) that sends your monitoring data to your Cloudflare account so you can see it in the dashboard. Wire Cloudflare Web Analytics into Zaraz so Zaraz controls when the RUM beacon loads:

1. Return to **Tag Setup** and select **Cloudflare Real User Monitoring**.
2. Step through the wizard (**Continue** > **Continue** > **Continue**) and select **Save**.  You don't need to change any settings away from the default. If the zone does not yet have a Web Analytics site, saving creates one automatically in **Enable with JS Snippet installation** mode.  
3. Under **Delivery & performance** > **Web tag management** > your domain > **Settings**, confirm that **Auto-inject script** is **on**.  Zaraz will inject automatically at the edge, and we'll use a Configuration Rule later to disable it on paths where it doesn't belong.
4. Check **Speed** > **Observatory** and make sure automatic RUM injection is disabled for the zone and subdomains, so RUM isn't injected outside Zaraz's consent gate.

#### If you already configured Web Analytics on your zone

You need to do a little more work to set the "Enable with JS Snippet installation" mode.

1. Go to **Observability** > **Analytics** > **Web Analytics**.
2. Open the `...` menu on your domain panel, then select **Manage site**.
3. Choose **Enable with JS Snippet installation** under **Automatic setup**, then select **Update**.
4. Give it about 30 seconds to propagate.

Leaving Web Analytics in automatic mode causes `https://cloudflareinsights.com/cdn-cgi/rum` to reject Zaraz-loaded beacons with a missing `Access-Control-Allow-Origin` CORS error.  The browser console logs will show the CORS error and you won't receive any web analytics data.

### 3. Enable and style Zaraz Consent Management

Now set up the consent modal and tie the RUM tool to an explicit opt-in purpose:

1. Go to **Delivery & performance** > **Web tag management** > **Consent** for your zone and turn on **Enable Consent Management**.
2. Leave **Consent cookie name** at its default (`zaraz-consent`).
3. In **Consent modal text**, paste your notice HTML.  Zaraz wraps this text inside `<p class="cf_consent-intro">`, so use `<br /><br />` for paragraph breaks rather than nested `<p>` tags.  Here is the HTML content I used:

   ```html
   With your permission, we use optional Cloudflare Web Analytics on public pages
   to measure aggregate visits and page performance.
   <br /><br />
   Analytics data is used solely to evaluate and improve these sites and is never
   sold or shared externally or internally. Your choice is saved in the
   <code>zaraz-consent</code> cookie for this domain and can be changed or
   withdrawn at any time via <strong>Privacy &amp; cookie settings</strong>. Read
   our <a href="/privacy">Privacy &amp; Cookies notice</a> for full details.
   ```

4. Under **Purposes**, select **Add new Purpose** and enter:
   - **Name:** `Web Analytics`
   - **Description:** `Measures aggregate visits, referrers, browser types, and Core Web Vitals on public pages using Cloudflare Web Analytics. Data is never sold or shared.`
5. Under **Assign purpose to tools**, assign **Cloudflare Real User Monitoring** to `Web Analytics`.  This is the gate: RUM will not load until the visitor explicitly opts in.
6. In **Custom CSS**, paste CSS that gives **Accept** and **Reject** equal visual prominence (no dark patterns burying the reject button), keeps links legible in dark mode, and meets WCAG 2.2 AA contrast, target-size, and keyboard-focus standards.  Here is mine:

   ```css
   .cf_modal {
     border-radius: 12px;
     border: 1px solid #d4d4d8;
     color: #18181b;
     background-color: #ffffff;
   }

   .cf_consent-intro {
     text-align: left;
     line-height: 1.55;
   }

   .cf_modal a {
     color: #0051c3;
     text-decoration: underline;
     text-underline-offset: 2px;
   }

   .cf_modal a:focus-visible,
   .cf_button:focus-visible,
   .cf_consent-element input[type='checkbox']:focus-visible {
     outline: 3px solid #0051c3;
     outline-offset: 2px;
   }

   .cf_consent-buttons {
     gap: 8px;
     background-color: #f4f4f5;
     border-top: 1px solid #e4e4e7;
     padding: 14px 20px;
   }

   .cf_button {
     min-height: 40px;
     height: auto;
     line-height: 1.25;
     padding: 8px 16px;
     margin: 0;
     border-radius: 8px;
     font-weight: 600;
     font-size: 0.9375rem;
     border: 2px solid transparent;
   }

   /* Equal visual prominence for Accept and Reject */
   #cf_consent-buttons__accept-all,
   #cf_consent-buttons__reject-all {
     background-color: #0051c3;
     border-color: #0051c3;
     color: #ffffff;
   }

   #cf_consent-buttons__accept-all:hover,
   #cf_consent-buttons__reject-all:hover {
     background-color: #003682;
     border-color: #003682;
   }

   #cf_consent-buttons__save {
     background-color: #ffffff;
     border-color: #0051c3;
     color: #0051c3;
   }

   #cf_consent-buttons__save:hover {
     background-color: #eff6ff;
   }

   @media (prefers-color-scheme: dark) {
     .cf_modal {
       background-color: #18181b;
       color: #f4f4f5;
       border-color: #3f3f46;
     }

     .cf_modal a {
       color: #68b5fb;
     }

     .cf_modal a:focus-visible,
     .cf_button:focus-visible,
     .cf_consent-element input[type='checkbox']:focus-visible {
       outline-color: #68b5fb;
     }

     .cf_consent-buttons {
       background-color: #09090b;
       border-top-color: #27272a;
     }

     #cf_consent-buttons__save {
       background-color: #18181b;
       border-color: #68b5fb;
       color: #68b5fb;
     }

     #cf_consent-buttons__save:hover {
       background-color: #27272a;
     }
   }
   ```

7. Select **Save**.

### 4. Add a persistent "Privacy & cookie settings" trigger

Consent rules don't stop at the first visit — visitors also need an easy way to change or withdraw their choice later.  Rather than adding a button and click handler to every app's source code, you can inject a persistent, keyboard-accessible trigger using a consent-exempt Zaraz **Custom HTML** tool:

1. Go to **Delivery & performance** > **Web tag management** > your domain > **Tag Setup**.
2. Select **Add new tool** > **Custom HTML**.
3. Proceed through the wizard using **Continue** until you get to the name of the tool step (should be two clicks).
4. Name the tool `Privacy Settings Trigger` and select **Continue**.
5. Fill in the action form:
   - **Action name:** `Render privacy settings button`
   - **Firing triggers:** **Pageview**
   - **HTML:** paste the snippet below:

   ```html
   <style>
     #cf-privacy-trigger {
       position: fixed;
       right: 16px;
       bottom: 16px;
       z-index: 9999;
       min-height: 40px;
       padding: 8px 14px;
       border: 1px solid #d4d4d8;
       border-radius: 9999px;
       background: #ffffff;
       color: #18181b;
       font:
         600 13px/1.2 system-ui,
         -apple-system,
         BlinkMacSystemFont,
         'Segoe UI',
         sans-serif;
       cursor: pointer;
       box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
     }
     #cf-privacy-trigger:hover {
       background: #f4f4f5;
     }
     #cf-privacy-trigger:focus-visible {
       outline: 3px solid #0051c3;
       outline-offset: 2px;
     }
     @media (prefers-color-scheme: dark) {
       #cf-privacy-trigger {
         background: #18181b;
         color: #f4f4f5;
         border-color: #3f3f46;
         box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
       }
       #cf-privacy-trigger:hover {
         background: #27272a;
       }
       #cf-privacy-trigger:focus-visible {
         outline-color: #68b5fb;
       }
     }
   </style>
   <script>
     (function () {
       if (document.getElementById('cf-privacy-trigger')) return;
       function mount() {
         if (!document.body || document.getElementById('cf-privacy-trigger'))
           return;
         var btn = document.createElement('button');
         btn.id = 'cf-privacy-trigger';
         btn.type = 'button';
         btn.textContent = 'Privacy & cookie settings';
         btn.addEventListener('click', function () {
           if (
             window.zaraz &&
             typeof window.zaraz.showConsentModal === 'function'
           ) {
             window.zaraz.showConsentModal();
           } else if (window.zaraz && window.zaraz.consent) {
             window.zaraz.consent.modal = true;
           }
         });
         document.body.appendChild(btn);
       }
       if (document.readyState === 'loading') {
         document.addEventListener('DOMContentLoaded', mount, { once: true });
       } else {
         mount();
       }
     })();
   </script>
   ```

6. Select **Save**.  Leave this tool unassigned to any consent purpose so it renders whether the visitor accepted or rejected analytics.

### 5. Scope where Zaraz runs with a Configuration Rule

For my demos, each application has a public front door at `/`, an authenticated app under `/app`, API endpoints under `/api`, and a static notice at `/privacy`.  I only want Zaraz injecting on `/` — never on the authenticated app, API responses, or `/privacy`.  The configuration rules are easy to understand (or you can get your favorite AI agent to turn your English-language requirements into the appropriate rule) so you can change this for your requirements.

You can enforce that for every site in the zone by [loading Zaraz selectively] with a single **Configuration Rule** (remember, you get 10 of these on the Free plan):

1. Go to your zone > **Rules** > **Overview** > **Create rule** > **Configuration Rules**.
2. Name the rule (for example, `Disable Zaraz outside public home page`).
3. Set **If incoming requests match...** to **Custom filter expression**:

   ```text
   (http.request.uri.path ne "/" and not starts_with(http.request.uri.path, "/cdn-cgi/zaraz/"))
   ```

4. Under **Then the settings are...**, enable **Disable Zaraz**, then select **Deploy** (at the bottom of the page).

Two details are worth calling out here.  First, do not forget the `not starts_with(http.request.uri.path, "/cdn-cgi/zaraz/")` clause — Zaraz serves its own script and endpoints under `/cdn-cgi/zaraz/`, and disabling Zaraz on that path will break the consent modal.  Second, if you have a multi-page public site rather than single-page front doors, flip the logic to disable Zaraz only on the paths you want to exclude (such as `/api/`, `/privacy`, or admin routes).

### 6. Publish, export, and check your metrics

1. Go back to **Delivery & performance** > **Web tag management** > your domain > **Tag setup**, select **Publish X changes** in the top right (it should say "Publish 3 changes"), review the diff, enter a short description, and select **Confirm**.
2. Whenever you change consent wording or purposes, you can export the published Zaraz configuration JSON (**Delivery & performance** > **Web tag management** > **Settings** > **Export**) and check it into source control so you keep an audit trail of what visitors saw and when.  This also allows you to re-import it if you need to set it up from scratch again.

To view Web Analytics for an individual site or demo, open **Observability** > **Analytics** > **Web Analytics**, select your shared domain site, and filter by **Host** (for example, `demo1.example.com`).

## Final thoughts

What I like most about this approach is what *doesn't* end up in my repositories.  Every demo's landing page stays plain HTML and CSS with zero analytics JavaScript and zero consent-banner plumbing.  When I add a new demo subdomain tomorrow — or point a proxied DNS record at an app running on AWS or Azure — it is covered before I write a single line of tracking code.

I am going to implement this on this blog as well.  I've used Google Analytics just to find out which articles are popular - this mechanism will allow me to get the feedback I want without feeding the advertising engine.  So everyone should be happier about that.

[Cloudflare Zaraz]: https://developers.cloudflare.com/zaraz/consent-management/
[Cloudflare Web Analytics]: https://developers.cloudflare.com/web-analytics/get-started/#set-up-rum-with-zaraz
[Web Analytics limits]: https://developers.cloudflare.com/web-analytics/limits/
[Zaraz pricing]: https://developers.cloudflare.com/zaraz/pricing-info/
[Configuration Rules]: https://developers.cloudflare.com/rules/configuration-rules/#availability
[loading Zaraz selectively]: https://developers.cloudflare.com/zaraz/advanced/load-selectively/
