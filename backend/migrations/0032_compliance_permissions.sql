-- POPIA controls (docs/SECURITY-REVIEW.md): permissions for the access-log
-- screen, data subject requests, and retention settings. All three are
-- owner-level by default (granted to every existing practice's Owner role
-- here; new practices get them automatically via Permission::ALL).

INSERT INTO permissions (key, description) VALUES
  ('compliance.view_access_log', 'See who has viewed a patient''s clinical record, and when'),
  ('compliance.manage_data_requests', 'Export, correct or action a deletion request for everything held about a person'),
  ('compliance.manage_retention', 'Set the practice''s record retention period and review records flagged past it');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN (
   'compliance.view_access_log', 'compliance.manage_data_requests', 'compliance.manage_retention')
ON CONFLICT DO NOTHING;
