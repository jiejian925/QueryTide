-- Original synthetic examples. Every row represents one purchase.
CREATE TABLE orders (
    order_id INTEGER PRIMARY KEY, state VARCHAR, purchase_date DATE,
    status VARCHAR, actual TIMESTAMP, promised DATE
);
INSERT INTO orders VALUES
(1,'SP','2018-05-01','delivered','2018-05-09 10:00','2018-05-08'),
(2,'SP','2018-05-02','delivered','2018-05-08 23:59','2018-05-08'),
(3,'RJ','2018-05-03','delivered','2018-05-06 11:00','2018-05-09'),
(4,'RJ','2018-05-31','delivered','2018-06-05 15:00','2018-06-06'),
(5,'RJ','2018-05-12','canceled',NULL,'2018-05-18'),
(6,'RJ','2018-05-13','delivered',NULL,'2018-05-19'),
(7,'SP','2018-06-01','delivered','2018-06-11 10:00','2018-06-10'),
(8,'SP','2018-06-02','delivered','2018-06-12 10:00','2018-06-10'),
(9,'RJ','2018-06-02','delivered','2018-06-04 12:00','2018-06-05'),
(10,'RJ','2018-06-04','delivered','2018-06-08 12:00','2018-06-09'),
(11,'RJ','2018-06-06','delivered','2018-06-11 12:00','2018-06-11'),
(12,'RJ','2018-06-09','delivered','2018-06-12 12:00','2018-06-19'),
(13,'RJ','2018-06-10','delivered','2018-06-15 12:00',NULL),
(14,'SP','2018-07-01','delivered','2018-07-10 12:00','2018-07-09');

-- Only the deliberate join-error test uses these child tables.
CREATE TABLE items AS SELECT order_id FROM orders UNION ALL SELECT 1;
CREATE TABLE payments AS SELECT order_id FROM orders UNION ALL SELECT 1;

CREATE VIEW delivery AS
SELECT order_id, state, purchase_date, actual::DATE > promised AS late
FROM orders
WHERE status = 'delivered' AND actual IS NOT NULL AND promised IS NOT NULL;
