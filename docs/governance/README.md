# AA8 AI Development Governance｜Reusable Policy Module

[AirAdmin8 Robotics｜Design System｜MASTER](https://www.figma.com/design/uo56l51NgUqit4976LV6P2?node-id=173-2) is the sole design file.
Use `docs/governance/hp-design-code-trace-v1.json` for all active mappings.
V3.1 owns content. V3.2 is archived, including frozen X2 geometry and legacy variable names.
V3.3 owns shared UI and the v33/ tokens. V3.4 assembles templates using the same Action and Field components.
Edit existing IDs in place. Keep historical evidence separate from current approval.
Run the existing Factory, build and governance checks, then verify G1, Go2 and H2 on PC and SP at the same commit on a separate device.
A green technical check grants no release permission.


Canonical shared-drive master:
G:\共有ドライブ\002_1_[SaaS製品]プロジェクト管理(受注してからPJ)\_PJ管理_雛形(毎回導入)\_社内ツール系_AI自動開発\案06_【社内aa8】_開発専用管理ポリシー\01_HP管理ポリシー

Version: AA8-HP-GOV-v1.1. The shared-drive copy is the policy master; this repo includes a version-pinned application adapter. Changes must have a version update, precise PR evidence and one controlled approval.

Modules:
- 00_CORE_CHANGE_CONTROL_V1.md: Common governance for ALL future AI projects.
- 01_HP_ADAPTER_V1.md: Four HP product families, authoritative components, QA.
- 02_CHANGE_REQUEST_TEMPLATE.md: Intake fields, impact matrix, acceptance.
- 03_MEASUREMENT_BASELINE.md: Factory efficiency measurement and no fake ROI.
- CHANGELOG.md: Auditable version changes.

Policy documents do NOT authorize a main merge, Pages release, new SKU or CRM Production data writes. One Factory and existing CI/QA remain the technical execution mechanism.

PM/CTO enforcement: docs/governance/hp-design-code-trace-v1.json and scripts/hp_governance_quality_gate.py. GitHub reuses its existing PR template and CI; no independent second Factory. Read-only trusted-base governance job is not a production approval and must become a required status in branch protection only after real run evidence and a separately authorized controlled settings change.
