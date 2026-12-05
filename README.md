# Book Vault: Reading Lanes

A standalone source sample from Book Vault, the web app I built and use to organize and track my reading.

[View the full Book Vault application source](https://github.com/kevincollins-dev/book-vault).

## Problem

I read two books at once. My to-be-read list says what I might read; it doesn't tell me what comes next in either queue. I added Reading Lanes to Currently Reading so each book stays visible alongside its own plan.

## What this sample shows

- **Plan changes:** Add books or series, reorder entries, and move them between lanes without changing the original plan object.
- **Rules:** Prevent duplicate entries and block starting a queued book when the current book or a prerequisite is unfinished.
- **Forecasting:** Estimate dates from reading history, honor a future start date, and leave estimates blank when the available data doesn't support one.

[`reading-lanes.cjs`](./reading-lanes.cjs) extracts the planning logic shared by Book Vault's browser and Apps Script code. The personal reading-list seed and app integrations are excluded; the only runtime change is a Node export. [The tests](./reading-lanes.test.cjs) use fictional books and exercise the sample without a browser, account, or dependency install.

## A forecast example

At an established pace of 20 pages per day, a 100-page book scheduled for December 10 is forecast to finish December 14. The next queued book starts December 15. The schedule uses December 10, not the day the plan is viewed. With no pace history, the scheduled start stays visible but the finish and downstream dates stay blank.

This excerpt reflects the planner in the supplied Book Vault v1.102 snapshot. That release also changes desktop cover feedback; the full interface and its screenshots are outside this logic sample.

## Run locally

With Node.js 22 or newer:

```sh
node --test reading-lanes.test.cjs
```

The full Book Vault application and its Google Sheets and AI integrations are not included. I designed and tested the workflow and used AI coding assistance for implementation and iteration. [See the full portfolio](https://kevin-collins-portfolio.thecollinsk.workers.dev/).
