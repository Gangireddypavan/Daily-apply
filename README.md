# DailyApply

**🔗 Open the site: https://gangireddypavan.github.io/Daily-apply/**

Free, updated every morning at 7:00 AM India time. No login, no ads, no paywall.

## About

DailyApply is a free job feed for freshers and early-career developers in India. Every morning it collects new **AI / ML, full-stack, web, data and software developer** jobs in **India and remote** straight from company career pages, so you see real openings, not reposts.

What you can do on the site:

- **Today's jobs:** new jobs from about 230 company career pages and 700+ YC startups. Filter by role, city and experience. Mark jobs as saved, applied or skipped.
- **Hyderabad & AP:** walk-in drives and job melas near you, and local startups that just raised money.
- **Startups:** YC startups hiring now, and startups in India and worldwide that were recently funded. Small teams are easier to get into.
- **Open source:** Indian and global projects with beginner-friendly issues, to build your GitHub profile.
- **Role Matcher and Resume Check:** upload your CV to find the 2 role types that fit you best, get a resume score out of 100 with fixes, and match it against a job description. Your CV is read in your browser and never uploaded.

Your saved and applied lists stay in your own browser.

## Deployment

The site is live at **https://gangireddypavan.github.io/Daily-apply/**: share this link with anyone.

- It runs on **GitHub Pages** (free hosting) from this repository.
- A **GitHub Actions** workflow (`.github/workflows/daily-jobs.yml`) collects fresh data every day at 7:00 AM India time and republishes the site by itself.
- Any push to `main` also republishes the site in about a minute.
- To refresh it by hand: **Actions → Daily jobs → Run workflow**.

To set up your own copy, see [Put it online](#put-it-online-updating-itself-every-morning-free) below.

## What's inside

| Path | What it does |
|---|---|
| `public/index.html` + `app.js` | **Today's jobs.** Filters (role, location, 38 Indian cities, experience: the years each job asks for, read from its description, date), New / Saved / Applied / Skipped tabs, search, Apply links, daily goal, Apply kit (copy your details in one click), CSV export of everything you applied to. Also **Search other job sites** (Naukri, Foundit, Wellfound, Internshala, LinkedIn: one click, set to your role, city and fresher level) and **+ Add a job** to track jobs you found anywhere else |
| `public/startups.html` + `startups.js` | **Startups.** Two tabs. **YC startups:** every Y Combinator company hiring right now (about 1,500), with filters for where (India, fully or partly remote, USA, Europe), team size, YC batch and industry, and a details box per company with what it does and links to its YC jobs page, website and YC profile. **Recently funded:** startups in India and worldwide that announced a pre-seed to Series B round in the last 90 days, with the news and links to find their careers page |
| `public/opensource.html` + `opensource.js` | **Open source.** India and Global tabs: projects that welcome new contributors, filters by language, and a side box per project with what it does, its links (GitHub, website, how to contribute, beginner issues), its newest beginner issues and, for Indian companies we track, their open jobs |
| `public/hyderabad.html` + `hyderabad.js` | **Hyderabad & AP.** Two tabs. **Walk-in drives** in Hyderabad, the rest of Telangana and Andhra Pradesh (IT / Non-IT / job melas, the drive dates, a Hide button). **Funded startups** in Telangana and Andhra Pradesh that just raised money (round, amount, news link) and their open jobs when they have a public job board |
| `public/match.html` + `match.js` | **Role Matcher.** Drop your CV (PDF/DOCX) and get your 2 best-fit role types. The CV is read **in your browser** and never uploaded |
| `public/resume.html` + `resume.js` | **Resume Check.** Drop your CV for a score out of 100 (what hiring systems can read, bullet strength, skills), bullets to rewrite, an optional job-description match %, and a ready-made AI review prompt to copy. Rules are based on the MIT-licensed [ResumeSkills](https://github.com/Paramchoudhary/ResumeSkills) checklists. Read **in your browser**, never uploaded |
| `public/cv.js` | Shared by both CV pages: reads PDF/DOCX in the browser and spots skills |
| `public/companies.html` | Which companies are checked, and how many matching jobs each has |
| `public/jobs.json` | The job list (made by the script, refreshed daily) |
| `data/companies.json` | **The list of companies to check.** Add more here |
| `scripts/fetch-jobs.mjs` | The collector. Reads each company's public job board (Greenhouse, Lever, Ashby, SmartRecruiters, Keka, Workday, Workable, Recruitee, Jobvite, JazzHR, iCIMS) and the YC jobs page of each hiring YC startup with an office in India or remote work, keeps matching roles and places, merges duplicate listings, notes jobs the company took down since yesterday (shown as **Closed** in your Saved / Applied tabs), writes `public/jobs.json` |
| `scripts/fetch-local.mjs` | The Hyderabad & AP collector (see below). Writes `public/local.json` |
| `scripts/fetch-startups.mjs` | The startups collector. Reads the public copy of YC's company directory ([yc-oss](https://github.com/yc-oss/api), refreshed daily), keeps the companies that are hiring, and reads funding headlines (see below). Writes `public/startups.json`; keeps yesterday's data if a source is down. Shares its headline reader `scripts/lib/news.mjs` with the Hyderabad & AP collector |
| `scripts/fetch-opensource.mjs` | The open-source collector (see below). Writes `public/opensource.json`; its India list is `data/opensource.json` |
| `scripts/serve.mjs` | Tiny local web server |
| `.github/workflows/daily-jobs.yml` | Runs the collectors every day at 7:00 AM India time and publishes the site |

Your Saved / Applied lists, filters and Apply kit are stored in **your browser only** (localStorage). Use the same browser each time, or download the CSV from the Applied tab as a backup.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```powershell
cd D:\Extension\dailyapply
node scripts/fetch-local.mjs
node scripts/fetch-startups.mjs
node scripts/fetch-opensource.mjs
node scripts/fetch-jobs.mjs
node scripts/serve.mjs
```

Then open http://localhost:8080. Run the first four commands again any time you want fresh data.

## How the Hyderabad & AP page is collected

`scripts/fetch-local.mjs` reads **open feeds** (RSS, made for apps to read) and keeps just a title, dates and link. Each card links back to the original post. When a freshersnow post's feed entry has no drive date, the script opens that one post to read the date (the site's robots.txt allows this).

- **Walk-in drives:** the walk-in posts of the freshersnow and job4freshers blogs, Telangana Today and Google News (job melas, walk-in drives), and any job titled "walk-in" on the company job boards. Only Hyderabad / Telangana / Andhra Pradesh places are kept, and off-campus (online) drives are left out. The drive dates are read from the post. A drive stays listed until its last day; a post with no date stays 7 days. Copies of the same drive on two blogs are merged.
- **Funded startups:** funding headlines ("X raises ₹5 crore in seed round") from Google News, Inc42, YourStory and Telangana Today. A startup is kept only when a headline calls it Hyderabad- / Telangana- / AP-based ("Hyderabad startup X", "Vizag-based X"), or two headlines tie it to one place and none says it's based elsewhere. Startups stay listed 180 days.
- **Their jobs:** for each startup, the script looks for a public job board under its name (Greenhouse, Lever, Ashby, Workable, Recruitee, Keka, JazzHR) that lists at least one job in India. When it finds one, `fetch-jobs.mjs` reads that board every morning too, so its jobs appear in Today's jobs (the Companies page marks it "funded startup"). Check one company yourself: `$env:FIND_BOARD="Acme Labs"; node scripts/fetch-local.mjs`.

Not collected: **Naukri** (its robots.txt blocks all bots), **Indeed** (refuses bots), **LinkedIn and Instagram** (need a login; their terms forbid automated reading). Telegram channels can be read, but in testing they had almost no Hyderabad walk-ins, so they're left out.

Walk-in posts come from blogs and news, not from the companies: confirm the date and venue before you travel. A real walk-in never asks you to pay.

## How YC startup jobs reach Today's jobs

`scripts/fetch-jobs.mjs` takes the hiring YC startups from `public/startups.json` that have an office in India or allow remote work (about 770), and reads each one's public jobs page on ycombinator.com, one at a time (YC refuses faster reading), India offices first. YC allows about 15 pages a minute, so this takes up to 45 minutes every morning, alongside Workday (the partly-remote startups start at a different one each day, so all get read over a few days); a push to the repo skips it and keeps yesterday's YC jobs. It keeps engineering and science jobs, then applies the same checks as every other board: the title must be one of your role types, the place must be in India or remote (a remote job tied to another country, like "Remote (US)", doesn't count), and the job must be under 90 days old. The experience level comes from the minimum experience YC shows. These jobs carry a green **YC** tag with the company's batch. Apply needs a free YC Work at a Startup account. A startup already in `data/companies.json` is read from its own board instead. The Companies page lists only the YC startups with matching jobs today.

## How the Recently funded tab is collected

`scripts/fetch-startups.mjs` reads funding headlines from open news feeds: Google News (international and Indian editions), TechCrunch, Inc42 and YourStory. A headline counts when it names a company and says it raised money ("Acme raises $3M seed round"). Rounds of Series C and later, debt, and anything of $100M or more are left out: this tab is for small companies. A startup counts as **Indian** when an Indian startup-news site reports it, or the headline names India, an Indian city or an amount in rupees. Startups stay listed 90 days after their news. When a startup is also a YC company, its card links to its YC jobs page.

## How the Open source page is collected

`scripts/fetch-opensource.mjs` uses GitHub's public API and writes `public/opensource.json`.

- **India:** the hand-picked list in `data/opensource.json` (one line per project: `{"repo": "owner/name", "org": "Company"}`). A project with no code change in 180 days, or archived, is left out.
- **Global:** GitHub's own search for the most-starred projects that changed in the last 30 days and have more than 5 beginner issues (top 100; course, tutorial and "awesome" lists are skipped).
- **For each project:** what it does (its GitHub description, cleaned up), language, stars, last activity, contributing guide, and its 3 newest **beginner issues with activity in the last 6 months and nobody assigned** (labels like "good first issue", "beginner", "easy"). Labels and the contributing guide are looked up again every 14 days.
- **Jobs:** when an Indian project's company is also in `data/companies.json` (for example Plane or SigNoz), its card shows that company's open jobs.

The daily run passes GitHub's built-in token, so it has 1,000 API calls an hour. Run locally without a token, GitHub allows only 60 an hour: the script reads what it can and keeps the previous data for the rest. With the GitHub CLI signed in: `$env:GITHUB_TOKEN = gh auth token; node scripts/fetch-opensource.mjs`.

## Put it online, updating itself every morning (free)

1. On github.com, create a new **empty** repository (no README), for example `dailyapply`. On a free account, make it **public**: GitHub Pages on private repos needs a paid plan. It only holds job links and code; your Applied list stays in your browser.
2. In that repository, go to **Settings → Pages**. Under **Source**, choose **GitHub Actions**. Do this before step 3, or the first run fails.
3. Push this folder (replace `YOUR-USERNAME`):

   ```powershell
   cd D:\Extension\dailyapply
   git init
   git add .
   git commit -m "DailyApply first version"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/dailyapply.git
   git push -u origin main
   ```

4. The push starts the **Daily jobs** workflow (see the **Actions** tab). When it's green, your site is at `https://YOUR-USERNAME.github.io/dailyapply/` (this copy lives at https://gangireddypavan.github.io/Daily-apply/). From then on it refreshes itself every morning at 7:00 AM India time. **Actions → Daily jobs → Run workflow** refreshes it any time.

**Your lists live in one browser, at one address.** Saved / Applied lists made at `localhost:8080` won't appear on the github.io site, and lists on your laptop won't appear on your phone. Pick one place to use every day. The CSV download in the Applied tab is your backup.

## Add more companies

Open a company's careers page and click any job. The web address tells you its job board and name:

| Address looks like | `ats` | `slug` |
|---|---|---|
| `job-boards.greenhouse.io/acme/...` or `boards.greenhouse.io/acme` | `greenhouse` | `acme` |
| `jobs.lever.co/acme/...` | `lever` | `acme` |
| `jobs.ashbyhq.com/acme/...` | `ashby` | `acme` |
| `jobs.smartrecruiters.com/Acme/...` | `smartrecruiters` | `Acme` |
| `acme.keka.com/careers/...` | `keka` | `acme` |
| `acme.wd5.myworkdayjobs.com/AcmeCareers/...` | `workday` | `acme/wd5/AcmeCareers` |
| `apply.workable.com/acme/...` | `workable` | `acme` |
| `acme.recruitee.com/o/...` | `recruitee` | `acme` |
| `jobs.jobvite.com/acme/job/...` | `jobvite` | `acme` |
| `acme.applytojob.com/apply/...` (JazzHR) | `jazzhr` | `acme` |
| `careers-acme.icims.com/jobs/...` | `icims` | `careers-acme` (everything before `.icims.com`) |

JazzHR and iCIMS pages don't show when a job was posted, so their jobs are dated the day DailyApply first sees them. The first run after you add such a company marks all of its jobs as new.

Add a line to `data/companies.json`:

```json
{"name": "Acme", "ats": "greenhouse", "slug": "acme"}
```

The Companies page shows whether each one could be read.

## Getting more jobs per day

The list has 231 companies, including Indian startups on Keka, Hyderabad startups (HighRadius, Zenoti, Minfy, Marut Drones, Perceptyne…), 34 large employers on Workday, and 20 on Workable, Recruitee, Jobvite, JazzHR and iCIMS (Nutanix, Proximity Works, Barracuda, HealthEdge, Weekday AI…). Only a handful of jobs are brand-new each day.

Companies marked `"large": true` in `data/companies.json` (public companies, or roughly 3,000+ people, and every Workday one) are hidden when you pick **Company → Startups only** on the jobs page. Add that mark to any big company you add. **The more India-hiring startups you add to `data/companies.json`, the more fresh jobs you get every morning.** See "Add more companies" above.

## Why Naukri, Foundit, Wellfound, Internshala and LinkedIn are links, not collected

These sites have no free public job feed, and their terms don't allow automated copying of their listings (they also block bots). So the jobs page has a **Search other job sites** panel: one click opens their own search, already set to your role, city (or work from home) and fresher level. When you find a good job there, use **+ Add a job** to put it in your Saved / Applied lists next to everything else. LinkedIn needs you to be logged in.

## Change what counts as a match

At the top of `scripts/fetch-jobs.mjs`:

- `ROLES`: the title words for each role type
- `EXCLUDE`: titles to skip (managers, sales, support…)
- `INDIA_CITIES`, `OTHER_REGION`: which places count
- `MAX_AGE_DAYS`: how old a job can be (default 90 days)
