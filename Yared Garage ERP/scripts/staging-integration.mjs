import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// Configure only against a newly provisioned, disposable staging project:
// ERP_STAGING_PROJECT_REF, ERP_STAGING_URL, ERP_STAGING_PUBLISHABLE_KEY
// ERP_STAGING_ORGANIZATION_ID, ERP_STAGING_OTHER_ORGANIZATION_ID
// ERP_STAGING_EMPLOYEE_USER_ID, ERP_STAGING_SECOND_EMPLOYEE_USER_ID
// ERP_STAGING_EDIT_MEMBER_ID, ERP_STAGING_DEACTIVATE_MEMBER_ID
// ERP_STAGING_PENDING_MEMBER_ID, ERP_STAGING_NONEXISTENT_MEMBER_ID, ERP_STAGING_ROLE_ID
// ERP_STAGING_SUPPLIER_ID, ERP_STAGING_UNIT_ID
// ERP_STAGING_OWNER_EMAIL/PASSWORD, ERP_STAGING_ADMIN_EMAIL/PASSWORD
// ERP_STAGING_FRONT_DESK_EMAIL/PASSWORD, ERP_STAGING_INVENTORY_EMAIL/PASSWORD
// ERP_STAGING_UNAUTHORIZED_EMAIL/PASSWORD
// ERP_STAGING_OTHER_ORG_EMAIL/PASSWORD
// ERP_STAGING_DISPOSABLE_DATA_CONFIRMED=YES
const productionProjectRef = 'mtxjuhmzdudagvuwapuy'
const projectRef = process.env.ERP_STAGING_PROJECT_REF
const url = process.env.ERP_STAGING_URL
const publishableKey = process.env.ERP_STAGING_PUBLISHABLE_KEY

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

function assertStagingTarget() {
  if (!projectRef || !url || !publishableKey) {
    throw new Error('Set ERP_STAGING_PROJECT_REF, ERP_STAGING_URL, and ERP_STAGING_PUBLISHABLE_KEY for a dedicated staging project.')
  }
  const parsedUrl = new URL(url)
  if (projectRef === productionProjectRef || parsedUrl.hostname === `${productionProjectRef}.supabase.co`) {
    throw new Error('Refusing to run integration tests against the linked production project.')
  }
  if (parsedUrl.protocol !== 'https:'
    || parsedUrl.username
    || parsedUrl.password
    || parsedUrl.hostname !== `${projectRef}.supabase.co`) {
    throw new Error('The staging URL hostname does not match ERP_STAGING_PROJECT_REF.')
  }
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error('ERP_STAGING_PROJECT_REF is not a valid Supabase project reference.')
  }
  if (process.env.ERP_STAGING_DISPOSABLE_DATA_CONFIRMED !== 'YES') {
    throw new Error('Confirm that the staging project and all configured test fixtures are disposable by setting ERP_STAGING_DISPOSABLE_DATA_CONFIRMED=YES.')
  }
}

function makeClient() {
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'yared-garage-staging-integration' } },
  })
}

async function signedInClient(emailName, passwordName) {
  const client = makeClient()
  const { error } = await client.auth.signInWithPassword({
    email: required(emailName),
    password: required(passwordName),
  })
  if (error) throw new Error(`Could not authenticate staging test account (${emailName}): ${error.message}`)
  return client
}

async function expectDenied(operation, description, { allowEmpty = false, onUnexpectedSuccess } = {}) {
  const { data, error } = await operation
  const denied = error || (allowEmpty && (data === null || (Array.isArray(data) && data.length === 0)))
  if (denied) return
  if (onUnexpectedSuccess) await onUnexpectedSuccess(data)
  assert.fail(`${description}: expected authorization denial`)
}

async function main() {
  assertStagingTarget()

  const organizationId = required('ERP_STAGING_ORGANIZATION_ID')
  const otherOrganizationId = required('ERP_STAGING_OTHER_ORGANIZATION_ID')
  const employeeUserId = required('ERP_STAGING_EMPLOYEE_USER_ID')
  const secondEmployeeUserId = required('ERP_STAGING_SECOND_EMPLOYEE_USER_ID')
  const editMemberId = required('ERP_STAGING_EDIT_MEMBER_ID')
  const deactivateMemberId = required('ERP_STAGING_DEACTIVATE_MEMBER_ID')
  const pendingMemberId = required('ERP_STAGING_PENDING_MEMBER_ID')
  const nonexistentMemberId = required('ERP_STAGING_NONEXISTENT_MEMBER_ID')
  const roleId = required('ERP_STAGING_ROLE_ID')
  const owner = await signedInClient('ERP_STAGING_OWNER_EMAIL', 'ERP_STAGING_OWNER_PASSWORD')
  const admin = await signedInClient('ERP_STAGING_ADMIN_EMAIL', 'ERP_STAGING_ADMIN_PASSWORD')
  const frontDesk = await signedInClient('ERP_STAGING_FRONT_DESK_EMAIL', 'ERP_STAGING_FRONT_DESK_PASSWORD')
  const inventory = await signedInClient('ERP_STAGING_INVENTORY_EMAIL', 'ERP_STAGING_INVENTORY_PASSWORD')
  const unauthorized = await signedInClient('ERP_STAGING_UNAUTHORIZED_EMAIL', 'ERP_STAGING_UNAUTHORIZED_PASSWORD')
  const otherOrgUser = await signedInClient('ERP_STAGING_OTHER_ORG_EMAIL', 'ERP_STAGING_OTHER_ORG_PASSWORD')
  const supplierId = required('ERP_STAGING_SUPPLIER_ID')
  const unitId = required('ERP_STAGING_UNIT_ID')
  const serviceIds = []
  const partIds = []
  const attendanceIds = []
  const documentIds = []
  const documentPaths = []
  const outcomes = []

  async function check(name, operation) {
    try {
      await operation()
      outcomes.push({ name, result: 'PASS' })
      console.log(`PASS ${name}`)
    } catch (error) {
      outcomes.push({ name, result: 'FAIL' })
      console.error(`FAIL ${name}: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }

  const suffix = randomUUID().slice(0, 8)
  let serviceForCrossOrg
  let attendanceForCrossOrg
  let payrollForCrossOrg
  let documentForCrossOrg
  if (editMemberId === deactivateMemberId
    || [editMemberId, deactivateMemberId, pendingMemberId].includes(nonexistentMemberId)) {
    throw new Error('Employee fixture IDs must be distinct, and the nonexistent-member fixture must not match a real fixture.')
  }
  const { data: employeeFixtures, error: fixtureError } = await owner.rpc('list_employee_roster', {
    p_organization_id: organizationId,
  })
  if (fixtureError) throw new Error(`Could not verify disposable employee fixtures: ${fixtureError.message}`)
  const fixtureById = new Map(employeeFixtures.map((member) => [member.membership_id, member]))
  for (const memberId of [editMemberId, deactivateMemberId]) {
    const member = fixtureById.get(memberId)
    if (!member
      || member.status !== 'active'
      || !member.job_title?.startsWith('Staging fixture:')) {
      throw new Error(`Employee fixture ${memberId} must be an active disposable staging member with a 'Staging fixture:' job title.`)
    }
  }
  if (!employeeFixtures.some((member) => member.user_id === employeeUserId && member.status === 'active')
    || !employeeFixtures.some((member) => member.user_id === secondEmployeeUserId && member.status === 'active')) {
    throw new Error('Attendance and payroll employee fixtures must be active members of the staging organization.')
  }
  const pendingFixture = fixtureById.get(pendingMemberId)
  if (!pendingFixture || pendingFixture.status !== 'pending_approval') {
    throw new Error('The approval-safety fixture must be an existing pending staging membership.')
  }
  console.log(`Authenticated integration target: verified staging ref ${projectRef}`)

  try {
    await check('Owner and Admin service create, list, edit, deactivate', async () => {
      for (const [client, marker] of [[owner, 'owner'], [admin, 'admin']]) {
        const name = `staging-${marker}-${suffix}`
        const { data: id, error } = await client.rpc('create_garage_service', {
          p_organization_id: organizationId,
          p_name: name,
          p_category: 'integration-test',
          p_description: 'Disposable staging integration record',
          p_standard_labor_price: 1,
          p_estimated_duration_minutes: 1,
        })
        if (error) throw error
        assert.ok(id)
        serviceIds.push(id)
        const listed = await client.rpc('list_garage_services', { p_organization_id: organizationId })
        if (listed.error) throw listed.error
        assert.ok(listed.data.some((row) => row.id === id))
        const update = await client.rpc('update_garage_service', {
          p_service_id: id,
          p_name: `${name}-edited`,
          p_category: 'integration-test',
          p_description: 'Edited disposable staging record',
          p_standard_labor_price: 2,
          p_estimated_duration_minutes: 2,
        })
        if (update.error) throw update.error
        const deactivate = await client.rpc('deactivate_garage_service', { p_service_id: id })
        if (deactivate.error) throw deactivate.error
        const finalList = await client.rpc('list_garage_services', { p_organization_id: organizationId })
        if (finalList.error) throw finalList.error
        assert.equal(finalList.data.find((row) => row.id === id)?.active, false)
        if (marker === 'owner') serviceForCrossOrg = id
      }
    })

    await check('Front Desk can list services but cannot create them', async () => {
      const list = await frontDesk.rpc('list_garage_services', { p_organization_id: organizationId })
      if (list.error) throw list.error
      assert.ok(Array.isArray(list.data))
      await expectDenied(frontDesk.rpc('create_garage_service', {
        p_organization_id: organizationId,
        p_name: `staging-frontdesk-denied-${suffix}`,
        p_category: null,
        p_description: null,
        p_standard_labor_price: 1,
        p_estimated_duration_minutes: null,
      }), 'Front Desk create service', {
        onUnexpectedSuccess: (id) => serviceIds.push(id),
      })
    })

    await check('Inventory part RPC create/update/supplier/active contract without stock changes', async () => {
      const { data: partId, error } = await inventory.rpc('create_part_with_supplier', {
        p_organization_id: organizationId,
        p_name: `staging-part-${suffix}`,
        p_sku: `STG-${suffix}`,
        p_part_number: null,
        p_category: 'integration-test',
        p_unit_id: unitId,
        p_reorder_level: 1.125,
        p_standard_cost: 1.25,
        p_location_id: null,
        p_supplier_id: supplierId,
      })
      if (error) throw error
      assert.ok(partId)
      partIds.push(partId)
      const { data: createdPart, error: createdPartError } = await owner.from('parts')
        .select('id, name').eq('organization_id', organizationId).eq('id', partId).single()
      if (createdPartError) throw createdPartError
      assert.equal(createdPart.name, `staging-part-${suffix}`)
      const { data: stockBefore, error: stockBeforeError } = await owner.from('inventory_stock')
        .select('quantity_on_hand').eq('organization_id', organizationId).eq('part_id', partId)
      if (stockBeforeError) throw stockBeforeError
      assert.equal(stockBefore.length, 0)
      const update = await inventory.rpc('update_part_details', {
        p_part_id: partId,
        p_name: `staging-part-edited-${suffix}`,
        p_sku: `STG-${suffix}`,
        p_part_number: null,
        p_category: 'integration-test',
        p_unit_id: unitId,
        p_reorder_level: 1.125,
        p_standard_cost: 1.25,
        p_supplier_id: supplierId,
        p_active: false,
      })
      if (update.error) throw update.error
      const { data: part, error: partError } = await owner.from('parts')
        .select('preferred_supplier_id, active, reorder_level').eq('organization_id', organizationId).eq('id', partId).single()
      if (partError) throw partError
      assert.deepEqual(part, { preferred_supplier_id: supplierId, active: false, reorder_level: 1.125 })
      const { data: stockAfter, error: stockAfterError } = await owner.from('inventory_stock')
        .select('quantity_on_hand').eq('organization_id', organizationId).eq('part_id', partId)
      if (stockAfterError) throw stockAfterError
      assert.deepEqual(stockAfter, [])
      const lowStock = await inventory.rpc('get_low_stock_parts', { p_organization_id: organizationId })
      if (lowStock.error) throw lowStock.error
      assert.ok(Array.isArray(lowStock.data))
      const movements = await inventory.rpc('list_stock_movements', {
        p_organization_id: organizationId,
        p_part_id: null,
        p_location_id: null,
        p_limit: 10,
      })
      if (movements.error) throw movements.error
      assert.ok(Array.isArray(movements.data))
      await expectDenied(unauthorized.rpc('create_part_with_supplier', {
        p_organization_id: organizationId,
        p_name: `staging-unauthorized-${suffix}`,
        p_sku: `DENY-${suffix}`,
        p_part_number: null,
        p_category: 'integration-test',
        p_unit_id: unitId,
        p_reorder_level: 0,
        p_standard_cost: 0,
        p_location_id: null,
        p_supplier_id: supplierId,
      }), 'Unauthorized inventory part creation', {
        onUnexpectedSuccess: (id) => partIds.push(id),
      })
      await expectDenied(otherOrgUser.rpc('get_low_stock_parts', { p_organization_id: organizationId }), 'Cross-org inventory listing')
      const { data: crossOrgPart, error: crossOrgPartError } = await otherOrgUser.from('parts')
        .select('id').eq('organization_id', organizationId).eq('id', partId)
      if (crossOrgPartError) throw crossOrgPartError
      assert.deepEqual(crossOrgPart, [])
    })

    await check('Attendance authorized create/edit/list and unauthorized denial', async () => {
      const date = '2099-01-01'
      const { data: inserted, error } = await frontDesk.from('attendance_records').insert({
        organization_id: organizationId,
        employee_id: employeeUserId,
        attendance_date: date,
        status: 'present',
        notes: `staging-${suffix}`,
      }).select('id').single()
      if (error) throw error
      attendanceIds.push(inserted.id)
      attendanceForCrossOrg = inserted.id
      const { data: listed, error: listError } = await frontDesk.from('attendance_records')
        .select('id').eq('organization_id', organizationId).eq('id', inserted.id)
      if (listError) throw listError
      assert.equal(listed.length, 1)
      await expectDenied(unauthorized.from('attendance_records').insert({
        organization_id: organizationId,
        employee_id: employeeUserId,
        attendance_date: date,
        status: 'present',
      }).select('id').single(), 'Unauthorized attendance insert', {
        onUnexpectedSuccess: (row) => attendanceIds.push(row.id),
      })
      const { data: edited, error: editError } = await admin.from('attendance_records')
        .update({ notes: `edited-${suffix}` }).eq('organization_id', organizationId).eq('id', inserted.id)
        .select('id').maybeSingle()
      if (editError) throw editError
      assert.equal(edited?.id, inserted.id)
    })

    await check('Owner-only payroll create/edit/cancel and guarded status transitions', async () => {
      const period = '2099-12'
      await expectDenied(admin.from('payroll_records').insert({
        organization_id: organizationId,
        employee_id: employeeUserId,
        pay_period: period,
        gross_salary: 100,
        net_salary: 90,
        notes: `unauthorized-staging-${suffix}`,
      }).select('id').single(), 'Non-owner payroll creation', {
        onUnexpectedSuccess: async (record) => {
          if (!record?.id) return
          const { error: cancelError } = await owner.rpc('cancel_payroll_record', {
            p_payroll_record_id: record.id,
          })
          if (cancelError) throw cancelError
        },
      })
      const { data: created, error } = await owner.from('payroll_records').insert({
        organization_id: organizationId,
        employee_id: employeeUserId,
        pay_period: period,
        gross_salary: 100,
        net_salary: 90,
        notes: `staging-${suffix}`,
      }).select('id').single()
      if (error) throw error
      payrollForCrossOrg = created.id
      const edit = await owner.from('payroll_records')
        .update({ gross_salary: 110, net_salary: 95, notes: `edited-${suffix}` })
        .eq('organization_id', organizationId).eq('id', created.id).select('id').maybeSingle()
      if (edit.error) throw edit.error
      assert.equal(edit.data?.id, created.id)
      await expectDenied(admin.from('payroll_records')
        .update({ status: 'approved' }).eq('organization_id', organizationId).eq('id', created.id)
        .select('id').maybeSingle(), 'Admin payroll approval transition', { allowEmpty: true })
      const { data: stillDraft, error: stillDraftError } = await owner.from('payroll_records')
        .select('status').eq('organization_id', organizationId).eq('id', created.id).single()
      if (stillDraftError) throw stillDraftError
      assert.equal(stillDraft.status, 'draft')
      const cancelled = await owner.rpc('cancel_payroll_record', { p_payroll_record_id: created.id })
      if (cancelled.error) throw cancelled.error
      const { data: cancelledRow, error: cancelledError } = await owner.from('payroll_records')
        .select('status').eq('organization_id', organizationId).eq('id', created.id).single()
      if (cancelledError) throw cancelledError
      assert.equal(cancelledRow.status, 'cancelled')

      const ownerRecord = await owner.from('payroll_records').insert({
        organization_id: organizationId,
        employee_id: secondEmployeeUserId,
        pay_period: period,
        gross_salary: 100,
        net_salary: 90,
        notes: `staging-owner-${suffix}`,
      }).select('id').single()
      if (ownerRecord.error) throw ownerRecord.error
      for (const status of ['approved', 'paid']) {
        const transition = await owner.from('payroll_records').update({ status })
          .eq('organization_id', organizationId).eq('id', ownerRecord.data.id).select('id').maybeSingle()
        if (transition.error) throw transition.error
        assert.equal(transition.data?.id, ownerRecord.data.id)
      }
      await expectDenied(owner.rpc('cancel_payroll_record', { p_payroll_record_id: ownerRecord.data.id }), 'Cancellation of paid payroll')
    })

    await check('Private document upload, signed download, metadata edit and delete', async () => {
      const storagePath = `${organizationId}/staging-${suffix}.pdf`
      documentPaths.push(storagePath)
      const file = new Blob(['%PDF-1.4\n% staging integration fixture\n%%EOF'], { type: 'application/pdf' })
      const upload = await owner.storage.from('garage-documents').upload(
        storagePath,
        file,
        { contentType: 'application/pdf', upsert: false },
      )
      if (upload.error) throw upload.error
      const { data: authData, error: authError } = await owner.auth.getUser()
      if (authError) throw authError
      assert.ok(authData.user)
      const { data: inserted, error } = await owner.from('garage_documents').insert({
        organization_id: organizationId,
        created_by: authData.user.id,
        filename: `staging-${suffix}.pdf`,
        file_type: 'application/pdf',
        document_type: 'integration-test',
        note: `staging-${suffix}`,
        storage_path: storagePath,
        file_size: file.size,
      }).select('id').single()
      if (error) throw error
      documentIds.push(inserted.id)
      documentForCrossOrg = { id: inserted.id, path: storagePath }
      const { data: signed, error: signedError } = await owner.storage.from('garage-documents')
        .createSignedUrl(storagePath, 60, { download: true })
      if (signedError) throw signedError
      const downloaded = await fetch(signed.signedUrl)
      assert.equal(downloaded.status, 200)
      const edit = await owner.from('garage_documents').update({ document_type: 'edited-test' })
        .eq('organization_id', organizationId).eq('id', inserted.id).select('id').maybeSingle()
      if (edit.error) throw edit.error
      assert.equal(edit.data?.id, inserted.id)
      const { data: persisted, error: persistedError } = await owner.from('garage_documents')
        .select('document_type').eq('organization_id', organizationId).eq('id', inserted.id).single()
      if (persistedError) throw persistedError
      assert.equal(persisted.document_type, 'edited-test')
      const { data: audit, error: auditError } = await owner.from('audit_logs').select('id')
        .eq('organization_id', organizationId).eq('entity_type', 'garage_documents')
        .eq('entity_id', inserted.id).limit(1)
      if (auditError) throw auditError
      assert.ok(audit.length > 0, 'Missing audit entry for garage_documents')
      const unauthorizedPath = `${organizationId}/unauthorized-${suffix}.pdf`
      await expectDenied(unauthorized.storage.from('garage-documents').upload(
        unauthorizedPath,
        file,
        { contentType: 'application/pdf', upsert: false },
      ), 'Unauthorized document upload', {
        onUnexpectedSuccess: () => documentPaths.push(unauthorizedPath),
      })
    })

    await check('Cross-organization denial for services, attendance, payroll, documents and Storage', async () => {
      assert.ok(serviceForCrossOrg && attendanceForCrossOrg && payrollForCrossOrg && documentForCrossOrg)
      await expectDenied(otherOrgUser.rpc('list_garage_services', { p_organization_id: organizationId }), 'Cross-org service listing')
      for (const [table, id] of [
        ['attendance_records', attendanceForCrossOrg],
        ['payroll_records', payrollForCrossOrg],
        ['garage_documents', documentForCrossOrg.id],
      ]) {
        const { data, error } = await otherOrgUser.from(table).select('id')
          .eq('organization_id', organizationId).eq('id', id)
        if (error) throw error
        assert.deepEqual(data, [], `Cross-org ${table} row leaked`)
      }
      await expectDenied(otherOrgUser.storage.from('garage-documents').createSignedUrl(documentForCrossOrg.path, 60), 'Cross-org document signed URL')
      await expectDenied(owner.rpc('list_employee_roster', { p_organization_id: otherOrganizationId }), 'Cross-org employee roster')
      await expectDenied(otherOrgUser.rpc('list_employee_roster', { p_organization_id: organizationId }), 'Cross-org employee roster access')

      const removal = await owner.storage.from('garage-documents').remove([documentForCrossOrg.path])
      if (removal.error) throw removal.error
      const deleted = await owner.from('garage_documents').delete()
        .eq('organization_id', organizationId).eq('id', documentForCrossOrg.id).select('id').maybeSingle()
      if (deleted.error) throw deleted.error
      assert.equal(deleted.data?.id, documentForCrossOrg.id)
      documentPaths.splice(documentPaths.indexOf(documentForCrossOrg.path), 1)
      documentIds.splice(documentIds.indexOf(documentForCrossOrg.id), 1)
    })

    await check('Employee roster, authorized job-title update/deactivation and approval safeguards', async () => {
      const roster = await owner.rpc('list_employee_roster', { p_organization_id: organizationId })
      if (roster.error) throw roster.error
      assert.ok(roster.data.some((row) => row.user_id === employeeUserId))
      const update = await admin.rpc('update_employee_job_title', {
        p_organization_member_id: editMemberId,
        p_job_title: `Staging ${suffix}`,
      })
      if (update.error) throw update.error
      const updatedRoster = await admin.rpc('list_employee_roster', { p_organization_id: organizationId })
      if (updatedRoster.error) throw updatedRoster.error
      assert.equal(
        updatedRoster.data.find((row) => row.membership_id === editMemberId)?.job_title,
        `Staging ${suffix}`,
      )
      const restoreTitle = await admin.rpc('update_employee_job_title', {
        p_organization_member_id: editMemberId,
        p_job_title: fixtureById.get(editMemberId).job_title,
      })
      if (restoreTitle.error) throw restoreTitle.error
      const deactivate = await admin.rpc('deactivate_employee', {
        p_organization_member_id: deactivateMemberId,
      })
      if (deactivate.error) throw deactivate.error
      const deactivatedRoster = await owner.rpc('list_employee_roster', { p_organization_id: organizationId })
      if (deactivatedRoster.error) throw deactivatedRoster.error
      assert.equal(deactivatedRoster.data.find((row) => row.membership_id === deactivateMemberId)?.status, 'inactive')
      await expectDenied(unauthorized.rpc('approve_organization_member', {
        p_organization_member_id: pendingMemberId,
        p_role_id: roleId,
      }), 'Unauthorized applicant approval/role assignment')
      await expectDenied(admin.rpc('approve_organization_member', {
        p_organization_member_id: nonexistentMemberId,
        p_role_id: roleId,
      }), 'Approval of arbitrary/nonexistent user membership')
      await expectDenied(unauthorized.rpc('set_organization_member_roles', {
        p_organization_member_id: editMemberId,
        p_role_ids: [roleId],
      }), 'Unauthorized employee role assignment')
      const finalRoster = await owner.rpc('list_employee_roster', { p_organization_id: organizationId })
      if (finalRoster.error) throw finalRoster.error
      assert.equal(finalRoster.data.find((row) => row.membership_id === pendingMemberId)?.status, 'pending_approval')
    })

    await check('Audit records are present for staging mutations', async () => {
      for (const [entity, id] of [
        ['garage_services', serviceForCrossOrg],
        ['attendance_records', attendanceForCrossOrg],
        ['payroll_records', payrollForCrossOrg],
      ]) {
        const { data, error } = await owner.from('audit_logs').select('id')
          .eq('organization_id', organizationId).eq('entity_type', entity).eq('entity_id', id).limit(1)
        if (error) throw error
        assert.ok(data.length > 0, `Missing audit entry for ${entity}`)
      }
    })
  } finally {
    let cleanupFailed = false
    for (const id of serviceIds) {
      const { error } = await owner.rpc('deactivate_garage_service', { p_service_id: id })
      if (error) {
        cleanupFailed = true
        console.error(`CLEANUP REQUIRED: could not deactivate disposable service ${id}: ${error.message}`)
      }
    }
    for (const path of documentPaths) {
      const { error } = await owner.storage.from('garage-documents').remove([path])
      if (error) {
        cleanupFailed = true
        console.error(`CLEANUP REQUIRED: could not remove disposable document object at ${path}: ${error.message}`)
      }
    }
    for (const id of documentIds) {
      const { error } = await owner.from('garage_documents').delete().eq('organization_id', organizationId).eq('id', id)
      if (error) {
        cleanupFailed = true
        console.error(`CLEANUP REQUIRED: could not remove disposable document metadata ${id}: ${error.message}`)
      }
    }
    for (const id of attendanceIds) {
      const { error } = await admin.from('attendance_records').delete().eq('organization_id', organizationId).eq('id', id)
      if (error) {
        cleanupFailed = true
        console.error(`CLEANUP REQUIRED: could not remove disposable attendance row ${id}: ${error.message}`)
      }
    }
    for (const id of partIds) {
      const { error } = await inventory.rpc('update_part_details', {
        p_part_id: id,
        p_name: `retired-staging-${id}`,
        p_sku: `RET-${id.slice(0, 8)}`,
        p_part_number: null,
        p_category: 'integration-test-retired',
        p_unit_id: unitId,
        p_reorder_level: 0,
        p_standard_cost: 0,
        p_supplier_id: null,
        p_active: false,
      })
      if (error) {
        cleanupFailed = true
        console.error(`CLEANUP REQUIRED: could not deactivate disposable part ${id}: ${error.message}`)
      }
    }
    for (const client of [owner, admin, frontDesk, inventory, unauthorized, otherOrgUser]) {
      await client.auth.signOut()
    }
    console.log('Staging fixtures intentionally retained for auditability: deactivated services/part/employee and payroll records.')
    if (cleanupFailed) process.exitCode = 1
  }

  if (outcomes.some((outcome) => outcome.result === 'FAIL')) process.exitCode = 1
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Staging integration setup failed.')
  process.exitCode = 1
}
