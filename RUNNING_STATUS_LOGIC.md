# Running Status Logic

| Status | Rule |
|---|---|
| Green — Right time | Delay <= 0 minutes |
| Yellow | 1–10 minutes late |
| Orange | More than 10 and <=30 minutes late |
| Red | More than 30 minutes late |
| Grey | Missing, invalid or expired report |

The latest valid observed arrival/departure event is used. The provider delay value is treated as minutes after unit validation in the existing fixture set.

Division totals count each distinct active train number once. Monitoring rows may overlap and are therefore not summed into the division total.

Right-Time % is calculated as:

`Right-time trains / trains with valid delay reports * 100`

No percentage is shown when no valid reports exist.
