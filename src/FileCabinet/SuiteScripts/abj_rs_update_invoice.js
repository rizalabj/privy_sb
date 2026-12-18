/**
 * @NApiVersion 2.1
 * @NScriptType Restlet
 */
define(['N/record', './abj_utils_privy_create_integration_log_record', 'N/runtime'], (record, integrationLogRecord, runtime) => {

    const INVOICE_FLAG_FIELDS = [
        { flagKey: 'sign', flagFieldId: 'custbody_abj_sign', dateKey: 'sign_date', dateFieldId: 'custbody_abj_sign_date' },
        { flagKey: 'tax_invoice', flagFieldId: 'custbody_abj_tax_invoice', dateKey: 'tax_invoice_date', dateFieldId: 'custbody_abj_tax_invoice_date' },
        { flagKey: 'soft_file', flagFieldId: 'custbody_abj_soft_file', dateKey: 'soft_file_date', dateFieldId: 'custbody_abj_soft_file_date' },
        { flagKey: 'hard_file', flagFieldId: 'custbody_abj_hard_file', dateKey: 'hard_file_date', dateFieldId: 'custbody_abj_hard_file_date' },
        { flagKey: 'upload_e_proc', flagFieldId: 'custbody_abj_upload_e_proc', dateKey: 'upload_e_proc_date', dateFieldId: 'custbody_abj_upload_e_proc_date' }
    ];

    const INVOICE_GROUP_FLAG_FIELDS = [
        { flagKey: 'sign', flagFieldId: 'custrecord_abj_sign', dateKey: 'sign_date', dateFieldId: 'custrecord_abj_signdateinvg' },
        { flagKey: 'tax_invoice', flagFieldId: 'custrecord_abj_taxinvoice', dateKey: 'tax_invoice_date', dateFieldId: 'custrecord_abj_taxinvoicedate' },
        { flagKey: 'soft_file', flagFieldId: 'custrecord_abj_softfile', dateKey: 'soft_file_date', dateFieldId: 'custrecord_abj_softfiledate' },
        { flagKey: 'hard_file', flagFieldId: 'custrecord_abj_hardfile', dateKey: 'hard_file_date', dateFieldId: 'custrecord_abj_hardfiledate' },
        { flagKey: 'upload_e_proc', flagFieldId: 'custrecord_abj_uploadeproc', dateKey: 'upload_e_proc_date', dateFieldId: 'custrecord_abj_uploadeprocdate' }
    ];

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

    // Validasi semua pasangan flag + date terlebih dahulu:
    // - Jika ada 1 atau lebih field yang di NetSuite sudah true lalu dikirim false -> kumpulkan semua & throw error
    // - Jika semua valid -> baru lakukan setValue untuk flag dan date-nya
    const validateAndSetFlags = (rec, payload, flagFields) => {
        const invalidFields = [];

        flagFields.forEach(({ flagKey, flagFieldId }) => {
            if (hasKey(payload, flagKey)) {
                const isChecked = Boolean(payload[flagKey]);
                const currentValue = Boolean(getFieldValue(rec, flagFieldId));

                if (currentValue && !isChecked) {
                    invalidFields.push(flagKey);
                }
            }
        });

        if (invalidFields.length > 0) {
            throw new Error(
                `The following field(s) are already true and cannot be changed to false: ${invalidFields.join(', ')}.`
            );
        }

        flagFields.forEach(({ flagKey, flagFieldId, dateKey, dateFieldId }) => {
            if (hasKey(payload, flagKey)) {
                const isChecked = Boolean(payload[flagKey]);
                setFieldValue(rec, flagFieldId, isChecked);
                setFieldValue(rec, dateFieldId, isChecked ? parseISODate(payload[dateKey]) : null);
            }
        });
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

            validateAndSetFlags(rec, payload, INVOICE_FLAG_FIELDS);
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

            validateAndSetFlags(rec, payload, INVOICE_GROUP_FLAG_FIELDS);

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

        let invoiceUpdate;
        if (!['invoice', 'invoice_group'].includes(context.transaction_type)) {
            invoiceUpdate = {
                status: false,
                message: 'Invalid transaction type. Only "invoice" or "invoice_group" is allowed.',
                id: null
            };
        } else {
            invoiceUpdate = context.transaction_type === 'invoice_group'
                ? updateInvoiceGroupRecord(context)
                : updateInvoiceRecord(context);
        }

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