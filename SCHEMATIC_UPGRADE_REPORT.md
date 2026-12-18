# Schematic Upgrade Report

## Root Cause

The former schematic implementation assigned stations to only three hardcoded corridors and explicitly omitted paths unless they shared a spine or met at Vadodara. Branch stations and branch paths were therefore unavailable in schematic mode.

## Implemented

- Replaced the three-spine-only projection with a topology-derived force layout.
- Added all available snapshot stations as nodes and snapshot path/leg relationships as edges.
- Added junction-preserving station and path rendering.
- Added section, branch, monitoring-group and individual corridor controls.
- Added collapsible sidebar and status dashboard.
- Added live-data manager adapter, punctuality thresholds and dashboard totals.
- Added keyboard controls for display operation.

## Verification Snapshot

- 97 mapped stations
- 258 snapshot path keys
- 7305 movement legs
- 580 distinct train numbers
- 478 schematic track paths rendered in the browser at the verified sample
- 26 active markers at the verified sample instant
