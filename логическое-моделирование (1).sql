-- База данных staff: автоматизация учёта сотрудников организации
-- PostgreSQL, кодировка UTF-8
-- Рекомендуется локаль ru_RU.UTF-8 (если доступна)

DROP DATABASE IF EXISTS staff;

-- Попытка создать с русской локалью. Если не получится — создайте вручную без LC_COLLATE/LC_CTYPE.
CREATE DATABASE staff
    WITH ENCODING = 'UTF8'
         TEMPLATE = template0;

\c staff

-- Домены для повторяющихся ограничений
CREATE DOMAIN phone_number AS varchar(20)
    CHECK (VALUE ~ '^\+?[0-9\- \(\)]{10,20}$');

CREATE DOMAIN positive_salary AS numeric(12,2)
    CHECK (VALUE > 0);

CREATE DOMAIN staff_role AS varchar(20)
    CHECK (VALUE IN ('руководитель', 'сотрудник'));

-- 1. Справочник сотрудников
CREATE TABLE employees (
    id          serial PRIMARY KEY,
    last_name   varchar(50)  NOT NULL,
    first_name  varchar(50)  NOT NULL,
    middle_name varchar(50),
    birth_date  date,
    phone       phone_number NOT NULL UNIQUE
);

-- 2. Справочник отделов
CREATE TABLE departments (
    id   serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE
);

-- 3. Справочник должностей (оклад зависит от должности)
CREATE TABLE positions (
    id     serial PRIMARY KEY,
    title  varchar(100) NOT NULL UNIQUE,
    salary positive_salary NOT NULL
);

-- 4. Связь: кто в каком отделе работает, на какой должности, с какой даты и в какой роли
-- Один сотрудник работает только в одном отделе (employee_id уникален)
CREATE TABLE department_members (
    employee_id   integer NOT NULL REFERENCES employees(id)   ON DELETE RESTRICT,
    department_id integer NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    position_id   integer NOT NULL REFERENCES positions(id)   ON DELETE RESTRICT,
    hired_on      date    NOT NULL,
    role          staff_role NOT NULL,
    PRIMARY KEY (employee_id),
    CONSTRAINT hired_not_future CHECK (hired_on <= CURRENT_DATE)
);

-- Индексы для удобства
CREATE INDEX idx_dept_members_department ON department_members(department_id);
CREATE INDEX idx_dept_members_position   ON department_members(position_id);

-- =====================
-- Учебные данные
-- =====================

INSERT INTO employees (last_name, first_name, middle_name, birth_date, phone) VALUES
('Иванов',   'Иван',      'Иванович',   '1985-05-15', '+7-900-111-22-33'),
('Петров',   'Пётр',      'Петрович',   '1990-08-20', '+7-900-222-33-44'),
('Смирнова', 'Ольга',     'Викторовна', '1995-12-10', '+7-900-333-44-55'),
('Сидорова', 'Анна',      'Сергеевна',  '1988-03-05', '+7-900-444-55-66'),
('Козлов',   'Алексей',   'Дмитриевич', '1992-07-12', '+7-900-555-66-77'),
('Морозова', 'Екатерина', 'Андреевна',  '1998-11-25', '+7-900-666-77-88');

INSERT INTO departments (name) VALUES
('Разработка'),
('Маркетинг');

INSERT INTO positions (title, salary) VALUES
('Старший разработчик',     120000),
('Разработчик',              90000),
('Тестировщик',              70000),
('Менеджер по маркетингу',   80000),
('Аналитик',                 75000),
('Контент-менеджер',         65000);

INSERT INTO department_members (employee_id, department_id, position_id, hired_on, role) VALUES
(1, 1, 1, '2022-03-15', 'руководитель'),
(2, 1, 2, '2023-09-01', 'сотрудник'),
(3, 1, 3, '2024-05-12', 'сотрудник'),
(4, 2, 4, '2024-01-10', 'руководитель'),
(5, 2, 5, '2024-06-20', 'сотрудник'),
(6, 2, 6, '2025-02-03', 'сотрудник');

-- Проверочный запрос
-- SELECT e.last_name || ' ' || e.first_name AS fio, d.name AS department, p.title AS position, p.salary, dm.hired_on, dm.role
-- FROM department_members dm
-- JOIN employees e ON e.id = dm.employee_id
-- JOIN departments d ON d.id = dm.department_id
-- JOIN positions p ON p.id = dm.position_id
-- ORDER BY d.name, dm.role DESC, e.last_name;
