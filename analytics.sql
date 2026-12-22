-- Дополнение к базе staff. Выполнять на подключении к staff.
-- Не удаляет и не изменяет существующие записи.
BEGIN;

CREATE OR REPLACE VIEW staff_directory AS
SELECT e.id AS employee_id,
       concat_ws(' ', e.last_name, e.first_name, e.middle_name) AS fio,
       e.phone, dm.department_id, d.name AS department,
       dm.position_id, p.title AS position, p.salary::numeric AS salary,
       dm.hired_on, dm.role::text AS role
FROM employees e
LEFT JOIN department_members dm ON dm.employee_id = e.id
LEFT JOIN departments d ON d.id = dm.department_id
LEFT JOIN positions p ON p.id = dm.position_id;

CREATE OR REPLACE VIEW department_summary AS
SELECT d.id AS department_id, d.name AS department,
       COUNT(dm.employee_id) AS employees_count,
       COUNT(dm.employee_id) FILTER (WHERE dm.role = 'руководитель') AS managers_count,
       ROUND(AVG(p.salary), 2) AS avg_salary,
       COALESCE(SUM(p.salary), 0)::numeric AS payroll
FROM departments d
LEFT JOIN department_members dm ON dm.department_id = d.id
LEFT JOIN positions p ON p.id = dm.position_id
GROUP BY d.id, d.name;

CREATE OR REPLACE VIEW position_summary AS
SELECT p.id AS position_id, p.title AS position, p.salary::numeric AS salary,
       COUNT(dm.employee_id) AS employees_count,
       (COUNT(dm.employee_id) * p.salary)::numeric AS payroll
FROM positions p
LEFT JOIN department_members dm ON dm.position_id = p.id
GROUP BY p.id, p.title, p.salary;

-- SQL-функция для поиска по ФИО, телефону, отделу и должности.
-- NULL в p_department означает все отделы.
CREATE OR REPLACE FUNCTION search_staff(p_query text DEFAULT '',
                                        p_department integer DEFAULT NULL)
RETURNS SETOF staff_directory
LANGUAGE sql STABLE
AS $$
  SELECT *
  FROM staff_directory s
  WHERE (p_department IS NULL OR s.department_id = p_department)
    AND (COALESCE(p_query,'') = '' OR
      strpos(lower(concat_ws(' ', s.fio, s.phone, s.department, s.position)),
             lower(p_query)) > 0)
$$;
COMMIT;
