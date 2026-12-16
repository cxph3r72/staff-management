BEGIN;
CREATE DOMAIN phone_number AS varchar(20)
 CHECK (VALUE ~ '^\+?[0-9\- \(\)]{10,20}$');
CREATE DOMAIN positive_salary AS numeric(12,2) CHECK (VALUE > 0);
CREATE DOMAIN staff_role AS varchar(20) CHECK (VALUE IN ('руководитель','сотрудник'));
CREATE TABLE employees (
 id serial PRIMARY KEY, last_name varchar(50) NOT NULL, first_name varchar(50) NOT NULL,
 middle_name varchar(50), birth_date date, phone phone_number NOT NULL UNIQUE
);
CREATE TABLE departments (id serial PRIMARY KEY,name varchar(100) NOT NULL UNIQUE);
CREATE TABLE positions (id serial PRIMARY KEY,title varchar(100) NOT NULL UNIQUE,salary positive_salary NOT NULL);
CREATE TABLE department_members (
 employee_id integer PRIMARY KEY REFERENCES employees(id) ON DELETE RESTRICT,
 department_id integer NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
 position_id integer NOT NULL REFERENCES positions(id) ON DELETE RESTRICT,
 hired_on date NOT NULL, role staff_role NOT NULL,
 CONSTRAINT hired_not_future CHECK (hired_on <= CURRENT_DATE)
);
CREATE INDEX idx_dept_members_department ON department_members(department_id);
CREATE INDEX idx_dept_members_position ON department_members(position_id);
INSERT INTO employees (last_name,first_name,middle_name,birth_date,phone) VALUES
 ('Иванов','Иван','Иванович','1985-05-15','+7-900-111-22-33'),
 ('Петров','Пётр','Петрович','1990-08-20','+7-900-222-33-44'),
 ('Смирнова','Ольга','Викторовна','1995-12-10','+7-900-333-44-55'),
 ('Сидорова','Анна','Сергеевна','1988-03-05','+7-900-444-55-66'),
 ('Козлов','Алексей','Дмитриевич','1992-07-12','+7-900-555-66-77'),
 ('Морозова','Екатерина','Андреевна','1998-11-25','+7-900-666-77-88');
INSERT INTO departments (name) VALUES ('Разработка'),('Маркетинг');
INSERT INTO positions (title,salary) VALUES ('Старший разработчик',120000),('Разработчик',90000),('Тестировщик',70000),('Менеджер по маркетингу',80000),('Аналитик',75000),('Контент-менеджер',65000);
INSERT INTO department_members VALUES (1,1,1,'2022-03-15','руководитель'),(2,1,2,'2023-09-01','сотрудник'),(3,1,3,'2024-05-12','сотрудник'),(4,2,4,'2024-01-10','руководитель'),(5,2,5,'2024-06-20','сотрудник'),(6,2,6,'2025-02-03','сотрудник');
COMMIT;
