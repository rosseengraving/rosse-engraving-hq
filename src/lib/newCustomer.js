// New-customer contact info on the order form (Landon, Dec 18, 2026).
// Pure helpers, unit tested: duplicate detection matches the Contacts
// add form, plus email, so the same business is not saved twice by
// accident. The warning is a pause, not a block — Save anyway works.

const norm = (v) => String(v || '').trim().toLowerCase()
const digits = (v) => String(v || '').replace(/\D/g, '')

export function findDuplicateContact(contacts = [], { customerName, person, phone, email, town } = {}) {
  const name = norm(customerName)
  const personName = norm(person)
  const phoneDigits = digits(phone)
  const emailNorm = norm(email)
  const townNorm = norm(town)
  return contacts.find((x) => {
    const sameBusinessTown = name !== '' &&
      norm(x.business) === name &&
      norm(x.town) === townNorm
    const samePhone = phoneDigits.length >= 7 && digits(x.phone) === phoneDigits
    const sameEmail = emailNorm !== '' && norm(x.email) === emailNorm
    const samePersonBusiness = personName !== '' && x.person &&
      norm(x.person) === personName &&
      norm(x.business) === name
    return sameBusinessTown || samePhone || sameEmail || samePersonBusiness
  }) || null
}

export function validateNewCustomer({ email } = {}) {
  const clean = String(email || '').trim()
  if (clean && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
    throw new Error('That email does not look right. Check it, or leave it blank.')
  }
}

// The contact row a new-customer order creates. The order's customer
// name is the contact's business (a person's name works the same way
// in Contacts). Status "customer" + blue already-contacted priority:
// they just ordered, so nobody should cold-call them. Sales orders
// assign the contact to the Sales person who took the order; owner /
// co-owner orders leave it unassigned for Landon to hand out.
export function newCustomerContact({ customerName, person, phone, email, town }, { isSales, currentUserId } = {}) {
  validateNewCustomer({ email })
  return {
    business: String(customerName || '').trim(),
    person: person ? person.trim() : null,
    phone: phone ? phone.trim() : null,
    email: email ? email.trim() : null,
    town: town ? town.trim() : null,
    priority: 'already_contacted',
    status: 'customer',
    notes: '',
    assignedTo: isSales ? currentUserId || null : null
  }
}
