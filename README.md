# DailyApply

My free daily job feed: fresh **AI / ML, full-stack, web development, data and software developer** jobs in **India and remote**, collected every morning straight from company job boards. No login, no paywall, no server to look after.

## What's inside

| Path | What it does |
|---|---|
| `public/index.html` + `app.js` | **Today's jobs.** Filters (role, location, 38 Indian cities, experience: the years each job asks for, read from its description, date), New / Saved / Applied / Skipped tabs, search, Apply links, daily goal, Apply kit (copy your details in one click), CSV export of everything you applied to. Also **Search other job sites** (Naukri, Foundit, Wellfound, Internshala, LinkedIn: one click, set to your role, city and fresher level) and **+ Add a job** to track jobs you found anywhere else |
| `public/match.html` + `match.js` | **Role Matcher.** Drop your CV (PDF/DOCX) and get your 2 best-fit role types. The CV is read **in your browser** and never uploaded |
| `public/resume.html` + `resume.js` | **Resume Check.** Drop your CV for a score out of 100 (what hiring systems can read, bullet strength, skills), bullets to rewrite, an optional job-description match %, and a ready-made AI review prompt to copy. Rules are based on the MIT-licensed [ResumeSkills](https://github.com/Paramchoudhary/ResumeSkills) checklists. Read **in your browser**, never uploaded |
| `public/cv.js` | Shared by both CV pages: reads PDF/DOCX in the browser and spots skills |
| `public/companies.html` | Which companies are checked, and how many matching jobs each has |
| `public/jobs.json` | The job list (made by the script, refreshed daily) |
| `data/companies.json` | **The list of companies to check.** Add more here |
| `scripts/fetch-jobs.mjs` | The collector. Reads each company's public job board (Greenhouse, Lever, Ashby, SmartRecruiters, Keka, Workday, Workable, Recruitee, Jobvite, JazzHR, iCIMS), keeps matching roles and places, merges duplicate listings, notes jobs the company took down since yesterday (shown as **Closed** in your Saved / Applied tabs), writes `public/jobs.json` |
| `scripts/serve.mjs` | Tiny local web server |
| `.github/workflows/daily-jobs.yml` | Runs the collector every day at 7:00 AM India time and publishes the site |

Your Saved / Applied lists, filters and Apply kit are stored in **your browser only** (localStorage). Use the same browser each time, or download the CSV from the Applied tab as a backup.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```powershell
cd D:\Extension\dailyapply
node scripts/fetch-jobs.mjs
node scripts/serve.mjs
```

Then open http://localhost:8080. Run the first command again any time you want fresh jobs.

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
