/**
 * @NApiVersion 2.1
 * @NScriptType UserEventScript
 */
define(['N/task', 'N/log', 'N/search', 'N/record', 'N/format', 'N/runtime'], (task, log, search, record, format, runtime) => {

    const ENV_FORMS = {
        [runtime.EnvType.PRODUCTION]: {
            INV_RECON: '168',         // Invoice Recon Variance
            INV_PG: '185',            // Privy - Invoice (Payment Gateway)
            JE_RECON_TARGET: 30,      // Target Custom Form JE Recon
            SO_PREPAID: '170',        // Privy - Sales Order Prepaid
            SO_POSTPAID_TOPUP: '173', // Privy - Sales Order Postpaid Top Up
            SO_PREPAID_BYPASS: '174', // Privy - Sales Order Prepaid By Pass
            SO_PREPAID_NO_TOPUP: '175'// Privy - Sales Order Prepaid Without Top Up
        },
        [runtime.EnvType.SANDBOX]: {
            INV_RECON: '100',         // Ganti dengan ID Sandbox
            INV_PG: '187',            // Ganti dengan ID Sandbox
            JE_RECON_TARGET: 30,      // Ganti dengan ID Sandbox
            SO_PREPAID: '195',        // Ganti dengan ID Sandbox
            SO_POSTPAID_TOPUP: '196', // Ganti dengan ID Sandbox
            SO_PREPAID_BYPASS: '189', // Ganti dengan ID Sandbox
            SO_PREPAID_NO_TOPUP: '191'// Ganti dengan ID Sandbox
        }
    };

    const FORMS = ENV_FORMS[runtime.envType] || ENV_FORMS[runtime.EnvType.SANDBOX];
    
    const APPROVAL_CONFIG = {
        'salesorder': {
            statusField: 'status',
            approvedValue: [
                'pendingFulfillment',
                'partiallyFulfilled',
                'pendingBillingPartFulfilled',
                'pendingBilling',
                'fullyBilled'
            ],
        },
        'invoice': {
            statusField: 'approvalstatus',
            approvedValue: [2],
            customInvoiceStatusField : 'custbody_abj_invoice_status',
            voidedValue : [7] // void = 7
        }
    };

    const setJournalLine = (params) => {
        const { jeRec, account, amount, lineJournal, itemDescription } = params;
        log.debug('setJournalLine', `Processing JE Line for Transaction: ${params.trxId} | Account: ${account} | Amount: ${amount} | Item Desc : ${itemDescription}`);
        
        // jeRec.selectLine({ sublistId: 'line', line: lineJournal });
        jeRec.selectNewLine({ sublistId: 'line' });
        if (account) {
            jeRec.setCurrentSublistValue({ sublistId: 'line', fieldId: 'account', value: account });
            jeRec.setCurrentSublistValue({ sublistId: 'line', fieldId: 'debit', value: amount });
            
        }
        
        const fieldMappings = {
            'custcol_abj_link_transaction': params.trxId,
            'cseg_abj_main_prod': params.mainProductSegment,
            'cseg_abj_sub_prod': params.subProductSegment,
            'custcol_abj_product_source': params.productSource,
            'cseg_abj_prod_type': params.productTypeSegment,
            'cseg_abj_enterprise': params.enterpriseSegment,
            'cseg_abj_merchant': params.merchantSegment,
            'cseg_abj_applicatio': params.applicationSegment,
            'cseg_abj_channel_se': params.channelSegment,
            'cseg_abj_billing_ty': params.prepaidPostpaidSegment,
            'class': params.classBillingType,
            'memo': itemDescription,
            'entity': params.entity,
            'custcol_abj_line_id_so': params.lineSO
        };

        for (const [fieldId, value] of Object.entries(fieldMappings)) {
            if (value) jeRec.setCurrentSublistValue({ sublistId: 'line', fieldId, value });
        }
        
        jeRec.commitLine({ sublistId: 'line' });
    };

    const createJournalEntry = (params) => {
        const { 
            jeRecId, 
            customFormId, // Opsional: Kosongkan jika ingin pakai form Standard
            startDate, 
            pic, 
            headerBillingType, 
            approved, 
            journalLines, // Array of object berisi data per baris yang sudah dimapping
            soLinkId,
            memo,
            currency,
            isNowVoided
        } = params;

        try {
            let jeRec = jeRecId 
                ? record.load({ type: record.Type.JOURNAL_ENTRY, id: jeRecId, isDynamic: true })
                : record.create({ type: record.Type.JOURNAL_ENTRY, isDynamic: true });

            
            
            if (customFormId) jeRec.setValue({ fieldId: 'customform', value: customFormId });
           
            if (startDate) jeRec.setValue({ fieldId: 'trandate', value: startDate });
            if (pic) jeRec.setValue({ fieldId: 'custbody2', value: pic });
            if (headerBillingType) jeRec.setValue({ fieldId: 'cseg_abj_billing_ty', value: headerBillingType });
            if (soLinkId) jeRec.setValue({ fieldId: 'custbody_abj_so_link', value: soLinkId });
            if (memo) jeRec.setValue({ fieldId: 'memo', value: memo });
            if (currency) jeRec.setValue({ fieldId: 'currency', value: currency });

            let isDeffered = jeRec.getValue({ fieldId: 'reversaldefer' });
            let reversalDate = jeRec.getValue({ fieldId: 'reversaldate' });
            if(isNowVoided){ // make sure invoice is voided before set to deferred
                if(!reversalDate && !isDeffered){ // only set if not already set    
                    log.debug('Setting JE to Deferred', `JE ID ${jeRec.id} is set to Deferred because the linked transaction is voided.`);
                    jeRec.setValue({ fieldId: 'reversaldefer', value: true });
                    var nowWibStr = format.format({
                        value: new Date(),
                        type: format.Type.DATETIME,
                        timezone: format.Timezone.ASIA_JAKARTA
                    });

                    var today = nowWibStr.split(' ')[0];
                    const parsedDate = format.parse({
                        value: today, // "23/12/2026"
                        type: format.Type.DATE
                    });

                    log.debug('Cek Tanggal', { nowWibStr: nowWibStr, today: today, parsedDate : parsedDate });
                    jeRec.setValue({
                        fieldId: 'reversaldate',
                        value: parsedDate
                    });
                }
            }

            const existingLineCount = jeRec.getLineCount({ sublistId: 'line' });
            log.debug('Existing Journal Lines', `Current JE has ${existingLineCount} lines. They will be removed before adding new lines.`);
            for (let i = existingLineCount - 1; i >= 0; i--) {
                jeRec.removeLine({ sublistId: 'line', line: i });
            }
            const newLineCount = jeRec.getLineCount({ sublistId: 'line' });
            log.debug('After Removal', `After removing, JE has ${newLineCount} lines.`);


            let lineJournal = 0;
            log.debug('Journal Lines to Process', `Total Lines: ${journalLines.length}`);   
            for (const line of journalLines) {
                log.debug('Creating Journal Line', `Line ${lineJournal + 1}: ${JSON.stringify(line)}`);
                setJournalLine({ ...line, jeRec, lineJournal });
                lineJournal++;
            }

            if (approved) jeRec.setValue({ fieldId: 'approvalstatus', value: 2 }); 

            return jeRec.save();
        } catch (error) {
            log.error('Error create journal entry blueprint', error);
            return null;
        }
    };


    const getCOAItems = (items) =>{
        let coaItems = search.create({
            type: 'item',
            filters: [['internalid', 'anyof', items.map(item => item.itemId)]],
            columns: ['custitem_abj_income_usage_account', 'incomeaccount', 'custitem_abj_reconciliation_account', 'custitem_abj_invoice_pg_coa']
        }).run().getRange({ start: 0, end: items.length });
        
        let itemAccounts = {};
        coaItems.forEach(item => {
            let reconAcc = item.getValue('custitem_abj_reconciliation_account');
            itemAccounts[item.id] = {
                incomeAccount: item.getValue('incomeaccount'),
                reconAccount : reconAcc,
                usageAccount: item.getValue('custitem_abj_income_usage_account'),
                discountAccount: reconAcc,
                pgAccount : item.getValue('custitem_abj_invoice_pg_coa')
            };
        });

        return itemAccounts;
    }

    const getLineItemData = (rec, trxId) =>{
        let extractedItems = [];
        let discountItems = [];
        let lineCount = rec.getLineCount({ sublistId: 'item' });
        let entity = rec.getValue({ fieldId: 'entity' }); 
        for (let i = 0; i < lineCount; i++) {
            let itemId = rec.getSublistValue({ sublistId: 'item', fieldId: 'item', line: i });
            if (!itemId) continue; // Skip baris kosong
            
            let itemType = rec.getSublistValue({ sublistId: 'item', fieldId: 'itemtype', line: i });
           
            let baseData = {
                itemId: itemId,
                itemType : itemType,
                rate: rec.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i }) || 0,
                finalPrice: rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_abj_final_price', line: i }) || 0,
                reconVariance: rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_abj_recon_variance', line: i }) || 0,
                oneTimeDiscount: Math.abs(rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_abj_dis_onetime_pcs', line: i }) || 0),
                trxId: trxId,
                mainProductSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_main_prod', line: i }),
                subProductSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_sub_prod', line: i }),
                productSource: rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_abj_product_source', line: i }),
                productTypeSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_prod_type', line: i }),
                enterpriseSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_enterprise', line: i }),
                merchantSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_merchant', line: i }),
                applicationSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_applicatio', line: i }),
                channelSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_channel_se', line: i }), 
                prepaidPostpaidSegment: rec.getSublistValue({ sublistId: 'item', fieldId: 'cseg_abj_billing_ty', line: i }), 
                classBillingType: rec.getSublistValue({ sublistId: 'item', fieldId: 'class', line: i }), 
                // itemText: rec.getSublistText({ sublistId: 'item', fieldId: 'item', line: i }),
                entity: entity,
                lineSO: rec.getSublistValue({ sublistId: 'item', fieldId: 'line', line: i }),
                amount: rec.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i }),
                itemDescription: rec.getSublistValue({ sublistId: 'item', fieldId: 'description', line: i }),
                priceListUsage : rec.getSublistValue({ sublistId: 'item', fieldId: 'custcol_abj_id_price_list_usage', line: i }) // buat ambil final price
            };

            // log.debug('Line Item Data', `Line ${i + 1}: ${JSON.stringify(baseData)}`);
            

            if (itemType === 'Discount') {
                discountItems.push(baseData);
            } else {
                extractedItems.push(baseData);
            }
        }

        return { extractedItems, discountItems}
    }

    const getFinalPriceFromPricelistUsage = (validReconItems) =>{
        try {
            let pricelistUsageIds = validReconItems.map(vi => vi.priceListUsage);
            log.debug('priceListUsageIds', pricelistUsageIds);
            let itemFinalPrices = {};
            let searchFinalPrice = search.create({
                type : 'customrecord_abj_privy_pricelist', // record pricelist
                filters : [
                    ['internalid', 'anyof', pricelistUsageIds]
                ],
                columns : ['custrecord_abj_price_final_price', 'internalid']
            });
            searchFinalPrice.run().each((result)=>{
                log.debug('result', result);
                let internalId = result.getValue({ name : 'internalid'});
                let finalPrice = result.getValue({ name : 'custrecord_abj_price_final_price'});

                itemFinalPrices[internalId] = {
                    internalId : internalId,
                    finalPrice : finalPrice
                }
            })

            return itemFinalPrices;
        } catch (error) {
            log.error('error search final price from pricelist usage', error);
            return [];
        }
    }

    const afterSubmit = (context) => {
        log.debug('After Submit Type', context.type);
        log.debug('After Submit Type', context);
        if (context.type === context.UserEventType.DELETE) return;

        const rec = context.newRecord;
        const oldRec = context.oldRecord;
        const recType = rec.type;
        const recId = rec.id;
        let memoHeader = '';

        if (!APPROVAL_CONFIG[recType]) return;
        const config = APPROVAL_CONFIG[recType];
        
        let customForm = String(rec.getValue({ fieldId: 'customform' }));
        let documentStatus = rec.getValue({ fieldId: 'custbody_abj_document_status' });
        let oldStatus = oldRec ? oldRec.getValue({ fieldId: config.statusField })?.toString().toLowerCase().replaceAll(" ", "") : null;
        let oldCustomInvoiceStatus = null;
        if (oldRec && config.customInvoiceStatusField) {
            oldCustomInvoiceStatus = oldRec.getValue({ fieldId: config.customInvoiceStatusField });
        }
        let newDbStatus = null;
        let newDbCustomInvoiceStatus = null;

        try {
            let columns = [config.statusField];
            if (recType === 'invoice' && config?.customInvoiceStatusField) {
                columns.push(config?.customInvoiceStatusField);
            }
            const lookup = search.lookupFields({ type: recType, id: recId, columns: columns });
            const rawDbValue = lookup[config.statusField];
            log.debug('Lookup Status', `Raw Value: ${JSON.stringify(rawDbValue)}`);
            const customInvoiceStatus = config.customInvoiceStatusField ? lookup[config.customInvoiceStatusField] : null;
            log.debug('Lookup Custom Invoice Status', `Raw Value: ${JSON.stringify(customInvoiceStatus)}`);

            newDbStatus = Array.isArray(rawDbValue) && rawDbValue.length > 0 
                ? rawDbValue[0].value?.toString().toLowerCase().replaceAll(" ", "") 
                : rawDbValue?.toString().toLowerCase().replaceAll(" ", "");
            newDbCustomInvoiceStatus = Array.isArray(customInvoiceStatus) && customInvoiceStatus.length > 0
                ? customInvoiceStatus[0].value 
                : customInvoiceStatus;
        } catch (e) {
            log.error('Lookup Status Error', e);
            newDbStatus = rec.getValue({ fieldId: config.statusField })?.toString().toLowerCase().replaceAll(" ", "");
            // di dalam catch (e)
            newDbCustomInvoiceStatus = null;
            if (config.customInvoiceStatusField) {
                newDbCustomInvoiceStatus = rec.getValue({ fieldId: config.customInvoiceStatusField });
            }    
        }

        const approvedVal = Array.isArray(config.approvedValue) 
            ? config.approvedValue.map(v => v.toString().toLowerCase().replaceAll(" ", "")) 
            : [config.approvedValue.toString().toLowerCase().replaceAll(" ", "")];
        let voidedVal = null;
        if (config.voidedValue) {
            if (Array.isArray(config.voidedValue)) {
                voidedVal = config.voidedValue.map(v => v.toString().toLowerCase().replaceAll(" ", ""));
            } else {
                voidedVal = [config.voidedValue.toString().toLowerCase().replaceAll(" ", "")];
            }
        }

        let isNowVoided = false;
        let justVoided = false;

        if (voidedVal && newDbCustomInvoiceStatus != null) {
            const normalizedCustomStatus = newDbCustomInvoiceStatus.toString().toLowerCase().replaceAll(" ", "");
            isNowVoided = voidedVal.includes(normalizedCustomStatus);
            justVoided = isNowVoided && (newDbCustomInvoiceStatus !== oldCustomInvoiceStatus);
        }

        const isNowApproved = approvedVal.includes(newDbStatus);
        const justApproved = isNowApproved && (newDbStatus !== oldStatus);


        log.debug('Approval Status Details', `Old: ${oldStatus} | New: ${newDbStatus} | IsApproved: ${isNowApproved}`);
        log.debug('Custom Invoice Status Details', `Old: ${oldCustomInvoiceStatus} | New: ${newDbCustomInvoiceStatus} | IsVoided: ${isNowVoided} | JustVoided: ${justVoided}`);

        // RECON JOURNAL (Invoice Recon / Invoice PG)
        if (customForm === FORMS.INV_RECON || customForm === FORMS.INV_PG) {
            let isPostpaid = rec.getValue({ fieldId: 'custbody_abj_is_postpaid' });
            let createdFrom = rec.getValue({ fieldId: 'createdfrom' });
            
            if (!isNowApproved) {
                log.audit('Skipping JE Creation', `Transaction ${recId} is not approved yet.`);
                return;
            }

            
            // =====================================================================
            // 1. KUMPULKAN DATA LINE ITEM (HANYA 1 KALI PERULANGAN)
            // =====================================================================
            let lineItemData = getLineItemData(rec, recId);
            if(customForm === FORMS.INV_RECON){
                let soRec = record.load({ type: record.Type.SALES_ORDER, id: createdFrom, isDynamic: true });
                lineItemData = getLineItemData(soRec, recId);
            }
            log.debug('Line Item Data Extracted', `Extracted Items: ${JSON.stringify(lineItemData.extractedItems)} | Discount Items: ${JSON.stringify(lineItemData.discountItems)}`);
            let extractedItems = lineItemData.extractedItems;
            let discountItems = lineItemData.discountItems;       
            let soLinkId = recId; // Asumsi link ke SO
            if (extractedItems.length === 0) return;
            
            // =====================================================================
            // 2. MAPPING DATA BERDASARKAN CUSTOM FORM
            // =====================================================================
            let journalLinesToSubmit = [];
            let targetCustomFormId = null; 

            // --- LOGIKA FORM INV_RECON (100) ---
            // journal recon (recon variance)
            if (customForm === FORMS.INV_RECON) {
                if(!createdFrom){
                    log.debug('createdFrom',createdFrom);
                    return;
                }

                if(!isPostpaid){
                    log.debug('isPostpaid',isPostpaid);
                    return;
                }
                targetCustomFormId = FORMS.JE_RECON_TARGET; // Set form 30
                let validReconItems = extractedItems.filter(item => item.reconVariance !== 0 && item.itemType != 'Kit');
                log.debug('Valid Recon Items', validReconItems);
                if (validReconItems.length === 0) return;
                // Ambil COA
                let itemAccounts = getCOAItems(validReconItems);
                log.debug('Item Accounts Mapping', itemAccounts);
                let finalPriceMapping = getFinalPriceFromPricelistUsage(validReconItems);
                log.debug('final price mapping', finalPriceMapping);

                // Map Debit/Credit Form 100
                for (const item of validReconItems) {
                    const itemAcc = itemAccounts[item.itemId];
                    const finalPricePriceListUsage = finalPriceMapping[item.priceListUsage];
                    let finalPrice = finalPricePriceListUsage.finalPrice || item.finalPrice;
                    const baseAmount = finalPrice * item.reconVariance;
                    const oneTimeDiscountAmount = item.oneTimeDiscount * item.reconVariance;
                    // const incomeAmount = (baseAmount + oneTimeDiscountAmount) * -1;
                    const incomeAmount = (baseAmount) * -1;
                    // const itemDesc = `${item.itemText} - Reconciliation`;
                    const itemDesc = `${item.itemDescription}`;
                    // log.debug('Mapping Line Item for Form 100'+' item id ' + item.itemId, `Item: ${item.itemText} | Item ACC : ${JSON.stringify(itemAcc)} | Base Amount: ${baseAmount} | One Time Discount: ${oneTimeDiscountAmount} | Income Amount: ${incomeAmount}`);
                    const createLine = (acc, amt, desc, eType = 'debit') => {
                        // log.debug('Creating Journal Line'+' item id ' + item.itemId, `Account: ${acc} | Amount: ${amt} | Description: ${desc || itemDesc} | Entry Type: ${eType}`);
                        journalLinesToSubmit.push({ ...item, account: acc, amount: amt, itemDescription: desc || itemDesc, entryType: eType });
                    };

                    if (item.reconVariance < 0) {
                        createLine(itemAcc.incomeAccount, baseAmount, itemDesc);
                        // if (item.oneTimeDiscount) createLine(itemAcc.discountAccount, oneTimeDiscountAmount, 'One Time Discount');
                        createLine(itemAcc.reconAccount, incomeAmount, itemDesc);
                    } else {
                        createLine(itemAcc.incomeAccount, baseAmount, itemDesc);
                        // if (item.oneTimeDiscount) createLine(itemAcc.discountAccount, oneTimeDiscountAmount, 'One Time Discount');
                        createLine(itemAcc.reconAccount, incomeAmount, itemDesc);
                    }
                }
            } 
            
            // recon bank
            if (customForm === FORMS.INV_PG) {
                let itemAccounts = getCOAItems(extractedItems);
                log.debug('Item Accounts Mapping', itemAccounts);
                memoHeader = 'Invoice PG Journal';
                
                // Map Debit/Credit Form 187 (Menggunakan semua extractedItems)
                for (const item of extractedItems) {
                    const itemAcc = itemAccounts[item.itemId];
                    let rateAmount = item.amount;
                    // const itemDesc = `${item.itemText}`;
                    const itemDesc = `${item.itemDescription}`;
                    // log.debug('Mapping Line Item for Form 187', `Item: ${item.itemText} | Rate Amount: ${rateAmount} | Income Account: ${itemAcc.incomeAccount} | PG Account: ${itemAcc.pgAccount}`);

                    const createLine = (acc, amt, desc, eType = 'debit') => {
                        journalLinesToSubmit.push({ ...item, account: acc, amount: amt, itemDescription: desc || itemDesc, entryType: eType });
                    };

                    if(rateAmount > 0){
                        createLine(itemAcc.incomeAccount, rateAmount, itemDesc);
                        createLine(itemAcc.pgAccount, rateAmount * -1, itemDesc, 'credit');
                    }

                }
            }

            if (journalLinesToSubmit.length > 0) {
                log.debug('Journal Lines to Submit', journalLinesToSubmit);
                const jeId = createJournalEntry({ // Fungsi blueprint dari jawaban sebelumnya
                    jeRecId: rec.getValue({ fieldId: 'custbody_abj_je_link' }),
                    customFormId: targetCustomFormId, 
                    startDate: rec.getValue({ fieldId: 'trandate' }),
                    pic: rec.getValue({ fieldId: 'custbody2' }),
                    headerBillingType: rec.getValue({ fieldId: 'cseg_abj_billing_ty' }),
                    approved: isNowApproved,
                    journalLines: journalLinesToSubmit,
                    soLinkId: soLinkId,
                    memo : memoHeader,
                    currency : rec.getValue({ fieldId: 'currency' }),
                    isNowVoided : isNowVoided   
                });
                
                if (jeId) {
                    record.submitFields({ type: recType, id: recId, values: { custbody_abj_je_link: jeId } });
                }
            }
            return;
        }

        // JOURNAL AMORT : MAP/REDUCE
        const allowedCustomForm = [
            FORMS.SO_PREPAID,         // Privy - Sales Order Prepaid
            FORMS.SO_POSTPAID_TOPUP,  // Privy - Sales Order Postpaid Top Up
            FORMS.INV_PG,             // Privy - Invoice (Payment Gateway)
            FORMS.SO_PREPAID_BYPASS,  // Privy - Sales Order Prepaid By Pass
            FORMS.SO_PREPAID_NO_TOPUP // Privy - Sales Order Prepaid Without Top Up
        ];
        if (!allowedCustomForm.includes(customForm)) {
            log.audit('Ignored Auto Amort CustomForm', customForm);
            return;
        }

        let isBilled = documentStatus == "8";
        if(customForm === FORMS.SO_PREPAID_NO_TOPUP && isBilled == false) {
            log.audit('Ignored Auto Amort SO Prepaid Without Top Up', 'Sales Order Document Status is not Billed');
            return;
        }

        // if(recId == '22670685') isNowApproved = true; // For testing purpose only, remove this line in production
        if (isNowApproved) {
            try {
                // const mrTask = task.create({
                //     taskType: task.TaskType.MAP_REDUCE,
                //     scriptId: 'customscript_abj_mr_trx_auto_create_je',
                //     params: { custscript_abj_rec_id: recId }
                // });
                // const taskId = mrTask.submit();
                // log.audit('Map/Reduce Triggered', `Task ID: ${taskId} | Record ID: ${recId}`);
                const mrTask2 = task.create({
                    taskType: task.TaskType.MAP_REDUCE,
                    scriptId: 'customscript_abj_mr_trx_auto_create_je_m',
                    params: { custscript_abj_trx_je_montly_rec_id : recId }
                });
                const taskId2 = mrTask2.submit();
                log.audit('Map/Reduce 2 Triggered', `Task ID: ${taskId2} | Record ID: ${recId}`);
            } catch (error) {
                log.error({ title: `Failed to trigger Map/Reduce for ID: ${recId}`, details: error });
            }
        }
    };

    return { afterSubmit };
});