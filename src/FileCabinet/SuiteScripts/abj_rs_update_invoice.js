/**
 * @NApiVersion 2.1
 * @NScriptType Restlet
 */
define(['N/record', './abj_utils_privy_create_integration_log_record', 'N/runtime'], (record, integrationLogRecord, runtime) => {

    const generateResponse = ({ statusParam, message, invoiceNumber, id }) => {
        const statusCode = statusParam ? 200 : 400;
        const status = statusParam ? 'success' : 'failed';
        return {
            status_code: statusCode,
            status: status,
            message: message,
            data: {
                invoice_number: invoiceNumber || '',
                internal_id: id || ''
            }
        };
    };

    const setFieldValue = (rec, fieldId, value) => {
        rec.setValue({
            fieldId: fieldId,
            value: value
        });
    };

    const getFieldValue = (rec, fieldId) => {
        return rec.getValue({
            fieldId: fieldId
        });
    };

    const hasKey = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

    const setIfExists = (rec, payload, key, fieldId, transformFn = null) => {
        if (hasKey(payload, key)) {
            const val = transformFn ? transformFn(payload[key]) : payload[key];
            setFieldValue(rec, fieldId, val);
        }
    };

    const parseISODate = (isoString) => {
        if (!isoString) {
            return null;
        }

        const datePart = String(isoString).split('T')[0];
        const parts = datePart.split('-');

        if (parts.length !== 3) {
            return null;
        }

        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);

        return new Date(year, month, day, 0, 0, 0, 0);
    };

    // Helper untuk pasangan flag + date:
    // - Jika flag tidak dikirim -> keduanya dilewati (tidak berubah)
    // - Jika di NetSuite sudah true dan payload mengirim false -> abaikan
    // - Jika flag true -> set flag true & set date dari payload
    // - Jika flag false -> set flag false & kosongkan date (null)
    const setFlagWithDate = (rec, payload, flagKey, flagFieldId, dateKey, dateFieldId) => {
        if (hasKey(payload, flagKey)) {
            const isChecked = Boolean(payload[flagKey]);
            const currentValue = Boolean(getFieldValue(rec, flagFieldId));

            if (currentValue && !isChecked) {
                return;
            }

            setFieldValue(rec, flagFieldId, isChecked);
            setFieldValue(rec, dateFieldId, isChecked ? parseISODate(payload[dateKey]) : null);
        }
    };

    const updateInvoiceRecord = (data) => {
        try {
            if (!data?.data?.invoice_internal_id) {
                return {
                    status: false,
                    message: 'invoice_internal_id is required for update invoice.',
                    id: null
                };
            }

            const payload = data.data;

            const rec = record.load({
                type: record.Type.INVOICE,
                id: payload.invoice_internal_id,
                isDynamic: true
            });

            log.debug('Invoice Data Payload', payload);

            setFlagWithDate(rec, payload, 'sign', 'custbody_abj_sign', 'sign_date', 'custbody_abj_sign_date');
            setFlagWithDate(rec, payload, 'tax_invoice', 'custbody_abj_tax_invoice', 'tax_invoice_date', 'custbody_abj_tax_invoice_date');
            setFlagWithDate(rec, payload, 'soft_file', 'custbody_abj_soft_file', 'soft_file_date', 'custbody_abj_soft_file_date');
            setFlagWithDate(rec, payload, 'hard_file', 'custbody_abj_hard_file', 'hard_file_date', 'custbody_abj_hard_file_date');
            setFlagWithDate(rec, payload, 'upload_e_proc', 'custbody_abj_upload_e_proc', 'upload_e_proc_date', 'custbody_abj_upload_e_proc_date');

            setIfExists(rec, payload, 'send_date_by_email', 'custbody_abj_sendbyemail', parseISODate);

            log.debug('saving', 'progress');
            const recId = rec.save();
            log.debug('saving', 'done ' + recId);

            return {
                status: true,
                message: 'Invoice updated successfully.',
                id: recId
            };
        } catch (error) {
            log.error('Error Update Invoice', error);
            if (error.name === 'RCRD_HAS_BEEN_CHANGED') {
                return {
                    status: true,
                    message: 'Invoice updated successfully.',
                    id: data.data.invoice_internal_id
                };
            }

            return {
                status: false,
                message: error.message,
                id: null
            };
        }
    };

    const updateInvoiceGroupRecord = (data) => {
        try {
            if (!data?.data?.invoice_internal_id) {
                return {
                    status: false,
                    message: 'invoice_internal_id is required for update invoice group.',
                    id: null
                };
            }

            const payload = data.data;

            const rec = record.load({
                type: 'invoicegroup',
                id: payload.invoice_internal_id,
                isDynamic: true
            });

            log.debug('Invoice Group Data Payload', payload);

            // NOTE: Pastikan field ID 'custrecord_abj_sign_date' dan nama key payload sesuai dengan NetSuite & request JSON
            setFlagWithDate(rec, payload, 'sign', 'custrecord_abj_sign', 'sign_date', 'custrecord_abj_sign_date');
            setFlagWithDate(rec, payload, 'tax_invoice', 'custrecord_abj_taxinvoice', 'tax_invoice_date', 'custrecord_abj_taxinvoicedate');
            setFlagWithDate(rec, payload, 'soft_file', 'custrecord_abj_softfile', 'soft_file_date', 'custrecord_abj_softfiledate');
            setFlagWithDate(rec, payload, 'hard_file', 'custrecord_abj_hardfile', 'hard_file_date', 'custrecord_abj_hardfiledate');
            setFlagWithDate(rec, payload, 'upload_e_proc', 'custrecord_abj_uploadeproc', 'upload_e_proc_date', 'custrecord_abj_uploadeprocdate');

            log.debug('saving', 'progress');
            const recId = rec.save();
            log.debug('saving', 'done ' + recId);

            return {
                status: true,
                message: 'Invoice Group updated successfully.',
                id: recId
            };
        } catch (error) {
            log.error('Error Update Invoice Group', error);
            if (error.name === 'RCRD_HAS_BEEN_CHANGED') {
                return {
                    status: true,
                    message: 'Invoice Group updated successfully.',
                    id: data.data.invoice_internal_id
                };
            }

            return {
                status: false,
                message: error.message,
                id: null
            };
        }
    };

    const put = (context) => {
        log.debug('context', context);

        if (!['invoice', 'invoice_group'].includes(context.transaction_type)) {
            return generateResponse({
                statusParam: false,
                message: 'Invalid transaction type. Only "invoice" or "invoice_group" is allowed.',
                invoiceNumber: context?.data?.invoice_number,
                id: null
            });
        }

        const invoiceUpdate = context.transaction_type === 'invoice_group'
            ? updateInvoiceGroupRecord(context)
            : updateInvoiceRecord(context);

        log.debug('invoiceUpdate', invoiceUpdate);

        const response = generateResponse({
            statusParam: invoiceUpdate.status,
            message: invoiceUpdate.message,
            invoiceNumber: context?.data?.invoice_number,
            id: invoiceUpdate.id
        });

        try {
            const integrationLogRecordId = context.log_id || null;
            const scriptObj = runtime.getCurrentScript();

            integrationLogRecord.createSOSIntegrationLog({
                jobName: 'ABJ RS | UPDATE INVOICE',
                jobType: 'Restlet - PUT',
                jobLink: 'JOB LINK - URL UPDATE INVOICE',
                reqBody: JSON.stringify(context),
                resBody: JSON.stringify(response),
                linkTrx: invoiceUpdate.id,
                status: invoiceUpdate.status,
                logId: integrationLogRecordId,
                scriptId: scriptObj.id,
                deploymentId: scriptObj.deploymentId,
                tranETPNumber: context?.data?.tran_etp || ''
            });
        } catch (logError) {
            log.error('Failed to create integration log', logError.message);
        }

        return response;
    };

    return {
        put
    };
});