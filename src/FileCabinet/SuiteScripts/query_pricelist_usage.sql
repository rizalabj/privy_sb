    SELECT 
    pl.id AS id, 
    pl.custrecord_abj_item_price_list AS item_id, 
    BUILTIN.DF(
        pl.custrecord_abj_item_price_list
    ) AS item_name, 
    pl.custrecord_abj_publised_price AS published_price, 
    pl.custrecord_abj_price_final_price AS final_price, 
    pl.custrecord_abj_price_discount_or_premium AS discount_or_premium, 
    pl.custrecord_abj_is_tiering AS is_tiering, 
    pl.custrecord_abj_accumulated_tiering AS is_accumulated_tiering, 
    pl.custrecord_abj_price_min_qty AS minimum_quantity, 
    pl.custrecord_abj_price_max_qty AS maximum_quantity, 
    '' AS customform, 
    pl.custrecord_abj_price_is_min_achieve AS is_min_achievement, 
    pl.custrecord_abj_minimum_achievement AS minimum_achievement, 
    pl.cseg_abj_enterprise AS enterprise_segment, 
    pl.cseg_abj_merchant AS merchant_segment, 
    pl.cseg_abj_applicatio AS application_segment, 
    pl.cseg_abj_channel_se AS channel_segment, 
    pl.custrecord_abj_billing_type AS billing_type, 
    pl.custrecord_abj_prepaid_postpaid AS is_prepaid_or_postpaid, 
    pl.custrecord_abj_pricing AS price_level, 
    pl.custrecord_abj_price_period_reset AS tiering_period, 
    BT.custrecord_abj_rev_rec_account AS billing_type_account, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.custcol_abj_dis_onetime_pcs ELSE NULL END AS so_one_time_discount_per_pcs, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.custcol_abj_qty_usage ELSE NULL END AS so_qty_usage,
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.quantity ELSE NULL END AS so_qty, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.transaction_id ELSE NULL END AS so_id, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.so_number ELSE NULL END AS so_number, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.so_trandate ELSE NULL END AS so_trandate, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 13 THEN sol.id ELSE NULL END AS so_line_id, 
    CASE WHEN pl.custrecord_abj_prepaid_postpaid = 12 
    AND pl.custrecord_abj_is_tiering = 'T' THEN COALESCE(usage_trx.total_usage_qty, 0) ELSE NULL END AS used_quantity 
    FROM 
    customrecord_abj_privy_pricelist pl 
    JOIN classification BT ON BT.id = pl.custrecord_abj_billing_type 
    LEFT JOIN (
        SELECT
            tl.custrecord_abj_balance_line_id_trx AS id,
            tl.custrecord_abj_balance_item AS item,
            tl.custrecord_abj_balance_pricelist_id AS custcol_abj_id_price_list_line,
            tl.custrecord_abj_balance_cust_hierarchy AS custcol_abj_privy_customer_hierarchy_,
            tl.custrecord_abj_balance_ser_startdate AS custcol_abj_billing_start_date,
            tl.custrecord_abj_balance_ser_enddate AS custcol_abj_billing_end_date,
            tl.custrecord_abj_balance_qty_order AS quantity,
            tl.custrecord_abj_balance_qty_usage AS custcol_abj_qty_usage,
            tl.custrecord_abj_disc_one_time_pcs AS custcol_abj_dis_onetime_pcs,
            tl.custrecord_abj_balance_trx_number,
            t.type AS so_type, 
            t.tranid AS so_number, 
            t.trandate AS so_trandate,
            t.id AS transaction_id  
        FROM 
        customrecord_abj_master_balance tl 
        JOIN transaction t ON t.id = tl.custrecord_abj_balance_trx_number
        WHERE 
        (
            t.type = 'SalesOrd' 
            AND (
            t.status = 'B' 
            OR t.status = 'D' 
            OR t.status = 'E' 
            OR t.status = 'F' 
            OR t.status = 'G'
            ) 
            AND (
            COALESCE(t.customForm, 0) != 191 
            OR t.custbody_abj_document_status = 8
            )
        ) 
        OR (
            t.type = 'CustInvc' 
            AND t.customForm = 187
        )
    ) sol ON sol.item = pl.custrecord_abj_item_price_list 
    AND sol.custcol_abj_id_price_list_line = pl.id 
    AND sol.custcol_abj_privy_customer_hierarchy_ = pl.custrecord_abj_cust_hierarchy 
    AND pl.custrecord_abj_prepaid_postpaid = 13 
    AND TO_DATE('2026-12-04', 'YYYY-MM-DD') BETWEEN sol.custcol_abj_billing_start_date 
    AND sol.custcol_abj_billing_end_date 
    LEFT JOIN (
        SELECT 
        tl.item, 
        tl.custcol_abj_id_price_list_line, 
        tl.custcol_abj_privy_customer_hierarchy_, 
        SUM(tl.quantity) AS total_usage_qty, 
        TRUNC(t.trandate, 'MM') AS usage_month, 
        TRUNC(t.trandate, 'YYYY') AS usage_year 
        FROM 
        transactionline tl 
        JOIN transaction t ON t.id = tl.transaction 
        WHERE 
        t.type = 'CuTrSale' 
        AND recordType = 'customsale_abj_usage_pre_postpaid' 
        GROUP BY 
        tl.item, 
        tl.custcol_abj_id_price_list_line, 
        tl.custcol_abj_privy_customer_hierarchy_, 
        TRUNC(t.trandate, 'MM'), 
        TRUNC(t.trandate, 'YYYY')
    ) usage_trx ON usage_trx.item = pl.custrecord_abj_item_price_list 
    AND usage_trx.custcol_abj_id_price_list_line = pl.id 
    AND usage_trx.custcol_abj_privy_customer_hierarchy_ = pl.custrecord_abj_cust_hierarchy 
    AND pl.custrecord_abj_prepaid_postpaid = 12 
    AND (
        (
        pl.custrecord_abj_price_period_reset = 1 
        AND usage_trx.usage_month = TRUNC(
            TO_DATE('2026-12-04', 'YYYY-MM-DD'), 
            'MM'
        )
        ) 
        OR (
        pl.custrecord_abj_price_period_reset = 2 
        AND usage_trx.usage_year = TRUNC(
            TO_DATE('2026-12-04', 'YYYY-MM-DD'), 
            'YYYY'
        )
        )
    ) 
    WHERE 
    pl.custrecord_abj_cust_hierarchy = '1067' 
    AND pl.custrecord_abj_customer_master = '10435' 
    AND pl.isinactive = 'F' 
    AND pl.custrecord_abj_is_usage = 'T' 
    AND (
        pl.custrecord_abj_prepaid_postpaid = 12 
        AND pl.custrecord_abj_pricelist_approval_status = 2 
        OR pl.custrecord_abj_prepaid_postpaid != 12
    ) 
    AND TO_DATE('2026-12-04', 'YYYY-MM-DD') BETWEEN pl.custrecord_abj_price_agree_start_date 
    AND pl.custrecord_abj_price_agree_end_date 
    AND pl.custrecord_abj_item_price_list IN (483) 
    ORDER BY 
    sol.so_trandate ASC NULLS LAST, 
    sol.transaction_id ASC NULLS LAST, 
    sol.id ASC NULLS LAST
