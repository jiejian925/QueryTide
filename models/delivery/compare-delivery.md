---
name: compare-delivery
description: Compare the late delivery rate across two adjacent purchase months.
enabled: true
---

Use late_rate for the combined two-month interval, grouped by purchase_month.
Keep any explicit state filter. Ask for the two months if the period is unclear.
Always show late orders and eligible orders with each rate. Show the change in
percentage points. If a month is missing or has zero eligible orders, label
the comparison unavailable. For a request about drivers, compare changes in
late order counts by state and label those as count changes. They cannot
establish a cause or explain a rate change on their own.
