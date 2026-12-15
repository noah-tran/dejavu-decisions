---
id: DEC-2026-023
title: Reject Custom SAML Attribute Mapping for Single-Deal Enterprise Ask
type: product
domain: product-roadmap
status: active
supersedes: null
date: 2026-06-09
deal_context: "$42k ACV prospect requesting custom Okta group-to-role sync before signature"
tags: [sso, saml, custom-engineering, enterprise, roadmap]
---

## Verdict
Do not build bespoke SAML attribute-to-role mapping for deals under $100k ACV; offer standard OIDC/SAML login plus SCIM on the Q4 roadmap instead.

## Give–Get / Trade-off
- **Give:** Priority inclusion in Q4 SCIM beta and a one-time CSV bulk-role import script run by Solutions Engineering.
- **Get:** Preserved 3 weeks of core engineering sprint capacity and avoided maintaining a one-off auth fork for a single tenant.

## Rejected Alternatives
- **Build custom Okta attribute parser in 2 weeks to close the $42k deal:** Rejected because engineering estimated 2.5 weeks plus ongoing security audit surface, delaying our multi-workspace launch that unlocks $280k in pipeline.
- **Discount the annual contract by 25% until SCIM ships:** Rejected because it permanently anchored renewal pricing lower for a temporary gap.

## Assumptions & Revisit Triggers
- **Assumption:** Core engineering team is 4 engineers and standard SAML 2.0 login satisfies 85%+ of current mid-market security reviews.
- **Revisit if:** Three or more $50k+ pipeline deals stall specifically on automated group-to-role sync in the same quarter.
