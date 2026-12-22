-- Запросы для демонстрации операций с БД staff.
-- Сначала выполнить analytics.sql. Выполнять каждый блок отдельно в DBeaver.

-- 1. Связь 4 таблиц: сотрудники, отделы, должности и назначения.
SELECT * FROM staff_directory ORDER BY department NULLS LAST, fio;

-- 2. Поиск: сотрудник, отдел, должность или телефон.
SELECT * FROM search_staff('Иванов', NULL);
SELECT * FROM search_staff('', (SELECT id FROM departments WHERE name = 'Разработка'));

-- 3. Состав и фонд окладов по отделам (GROUP BY, COUNT, AVG, SUM).
SELECT department, employees_count, managers_count, avg_salary, payroll
FROM department_summary ORDER BY payroll DESC;

-- 4. Сотрудники с окладом выше среднего по назначенным сотрудникам (подзапрос).
SELECT fio, department, position, salary
FROM staff_directory
WHERE salary > (SELECT AVG(salary) FROM staff_directory)
ORDER BY salary DESC;

-- 5. Отделы, где работают два сотрудника или больше (HAVING).
SELECT d.name, COUNT(dm.employee_id) AS employees_count
FROM departments d
JOIN department_members dm ON dm.department_id = d.id
GROUP BY d.id, d.name
HAVING COUNT(dm.employee_id) >= 2;

-- 6. Должности, на которых нет назначенных сотрудников (LEFT JOIN).
SELECT position, salary
FROM position_summary WHERE employees_count = 0;

-- 7. Сотрудники без назначения.
SELECT fio, phone FROM staff_directory WHERE department_id IS NULL ORDER BY fio;

-- 8. Сводные показатели по организации.
SELECT COUNT(*) AS employees_total,
       COUNT(department_id) AS assigned,
       COUNT(*) - COUNT(department_id) AS unassigned,
       ROUND(AVG(salary),2) AS avg_salary,
       COALESCE(SUM(salary),0) AS payroll
FROM staff_directory;

-- 9. Демонстрация INSERT, UPDATE, DELETE на отдельных учебных записях.
-- Выполнить весь блок BEGIN ... ROLLBACK целиком.
-- Никакие строки основной базы не удаляются, тестовые изменения откатываются.
-- Последовательности serial могут получить пропуски в номерах — это нормально.
BEGIN;
CREATE TEMP TABLE demo_staff_ids (kind text PRIMARY KEY, id integer) ON COMMIT DROP;

WITH inserted AS (
  INSERT INTO employees(last_name, first_name, middle_name, birth_date, phone)
  VALUES ('Тестов', 'Учебный', 'Пример', '2000-01-15', '+7-999-000-00-01')
  RETURNING id
) INSERT INTO demo_staff_ids SELECT 'employee', id FROM inserted;

WITH inserted AS (
  INSERT INTO departments(name) VALUES ('Учебный отдел (демонстрация)') RETURNING id
) INSERT INTO demo_staff_ids SELECT 'department', id FROM inserted;

WITH inserted AS (
  INSERT INTO positions(title, salary) VALUES ('Практикант (демонстрация)', 30000) RETURNING id
) INSERT INTO demo_staff_ids SELECT 'position', id FROM inserted;

INSERT INTO department_members(employee_id, department_id, position_id, hired_on, role)
VALUES ((SELECT id FROM demo_staff_ids WHERE kind='employee'),
        (SELECT id FROM demo_staff_ids WHERE kind='department'),
        (SELECT id FROM demo_staff_ids WHERE kind='position'),
        CURRENT_DATE, 'сотрудник');

SELECT * FROM staff_directory
WHERE employee_id = (SELECT id FROM demo_staff_ids WHERE kind='employee');

UPDATE employees SET first_name = 'Проверочный'
WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='employee');
UPDATE positions SET salary = 35000
WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='position');
UPDATE departments SET name = 'Учебный отдел (обновлённый)'
WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='department');
UPDATE department_members SET role = 'руководитель'
WHERE employee_id = (SELECT id FROM demo_staff_ids WHERE kind='employee');

SELECT * FROM staff_directory
WHERE employee_id = (SELECT id FROM demo_staff_ids WHERE kind='employee');

DELETE FROM department_members WHERE employee_id = (SELECT id FROM demo_staff_ids WHERE kind='employee');
DELETE FROM employees WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='employee');
DELETE FROM positions WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='position');
DELETE FROM departments WHERE id = (SELECT id FROM demo_staff_ids WHERE kind='department');
ROLLBACK;
