# Make your own Time Blocking planner

Use Node.js 22 or later. Keep the lockfile with the source so contributors and GitHub Actions install the same packages.

```sh
npm ci
npm test
npm start
```

Open the [local planner](http://127.0.0.1:4273/) and try the [sample day](http://127.0.0.1:4273/?view=demo). Use synthetic plans in screenshots and bug reports.

## Customize the app

- Edit the palette, type, and spacing in `styles.css`. The interface uses Georgia for headings, Geneva for interface text, and one hue within each block color family.
- Edit the name and share metadata in `index.html`. Replace `assets/planner-mark.svg` and the Mac Dock icon at `mac/AppIcon.icns` with your own logo. Update `assets/share-preview.svg` and export it to `assets/share-preview.png` at 1200 × 630.
- Edit the synthetic sample day in `fixtures.mjs`.
- Keep planning rules in `planner.mjs` and `planning.mjs`. Agent drafts go through the same review as typed and pasted plans.
- Check a phone-width viewport, keyboard focus, and Reduce Motion when changing the interface.

## Put your copy on GitHub

Add these source files, including the `.github` folder, to a repository you own. GitHub Actions checks the tests and browser build on pushes and pull requests.

To publish the static app, choose **GitHub Actions** under **Settings → Pages → Source**. Run **Publish to GitHub Pages** from **Actions**. The workflow uses the Pages URL for share metadata.

API keys belong in your local environment. Copy `.env.example` to `.env` to try API drafting locally and run `node --env-file=.env server.mjs`. The static build can use the public `GOOGLE_CALENDAR_CLIENT_ID` Actions variable when configured for that site’s origin. [GitHub Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

The source is available under the [MIT License](LICENSE). Keep the license notice when sharing a copy.
