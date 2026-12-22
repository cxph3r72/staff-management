-- Автоматическая проверка ограничений PostgreSQL без изменения рабочих записей.
-- Выполнить целиком на базе staff. В журнале сообщений появятся результаты.
-- Все тестовые данные откатываются, serial может пропустить номера.
BEGIN;
DO $$
DECLARE
    emp_id integer;
    dept_id integer;
    pos_id integer;
    existing_phone text;
    existing_employee integer;
    occupied_department integer;
BEGIN
    SELECT phone INTO existing_phone FROM employees LIMIT 1;
    SELECT employee_id, department_id INTO existing_employee, occupied_department
    FROM department_members LIMIT 1;

    IF existing_phone IS NULL OR existing_employee IS NULL THEN
        RAISE EXCEPTION 'Для проверки нужны учебные данные из schema.sql';
    END IF;

    BEGIN
        INSERT INTO employees(last_name, first_name, phone)
        VALUES ('Тест','Дубликат', existing_phone);
        RAISE EXCEPTION 'FAIL: уникальный телефон не проверяется';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'OK: дубликат телефона запрещён';
    END;

    BEGIN
        INSERT INTO positions(title, salary) VALUES ('Тест отрицательного оклада', -1);
        RAISE EXCEPTION 'FAIL: отрицательный оклад принят';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'OK: отрицательный оклад запрещён';
    END;

    INSERT INTO employees(last_name, first_name, phone)
    VALUES ('Тестов', 'Ограничения', '+7-999-000-00-02') RETURNING id INTO emp_id;
    INSERT INTO departments(name) VALUES ('Отдел (проверка ограничений)') RETURNING id INTO dept_id;
    INSERT INTO positions(title, salary) VALUES ('Должность (проверка ограничений)', 1000)
    RETURNING id INTO pos_id;

    BEGIN
        INSERT INTO department_members VALUES (emp_id, dept_id, pos_id, CURRENT_DATE+1, 'сотрудник');
        RAISE EXCEPTION 'FAIL: будущая дата принята';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'OK: дата приёма в будущем запрещена';
    END;

    BEGIN
        INSERT INTO department_members VALUES (emp_id, dept_id, pos_id, CURRENT_DATE, 'гость');
        RAISE EXCEPTION 'FAIL: неверная роль принята';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'OK: недопустимая роль запрещена';
    END;

    BEGIN
        INSERT INTO department_members VALUES (existing_employee, dept_id, pos_id, CURRENT_DATE, 'сотрудник');
        RAISE EXCEPTION 'FAIL: повторное назначение принято';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'OK: сотрудник может иметь только одно назначение';
    END;

    BEGIN
        DELETE FROM departments WHERE id = occupied_department;
        RAISE EXCEPTION 'FAIL: занятому отделу разрешено удаление';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'OK: удаление занятого отдела запрещено';
    END;
END $$;
ROLLBACK;
