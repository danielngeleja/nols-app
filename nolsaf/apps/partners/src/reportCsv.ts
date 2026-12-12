import type { OwnerReportData, OwnerReportFilters, OwnerReportTab } from "./ownerReports";
function csvCell(value:unknown){let text=value==null?"":String(value);if(typeof value==="string"&&/^[=+@]|^-(?!\d)/.test(text))text=`'${text}`;return `"${text.replace(/"/g,'""')}"`;}
export function reportCsv(tab:OwnerReportTab,data:OwnerReportData,filters:OwnerReportFilters){
  const rows:unknown[][]=[["NoLSAF Partners report",tab],["From",filters.from,"To",filters.to],["Property",filters.propertyId??"All","Grouping",filters.groupBy],[]];
  if(tab==="overview"){
    const report=data.overview;rows.push(["Metric","Value"],...Object.entries(report?.kpis||{}),[],["Period","Gross TZS","Owner net TZS","Bookings"],...(report?.series||[]).map(row=>[row.key,row.gross,row.net,row.bookings]),[],["Property","Owner net TZS"],...(report?.topProperties||[]).map(row=>[row.title,row.net]));
  }else if(tab==="revenue")rows.push(["Invoice","Issued","Property","Status","Gross TZS","Commission TZS","Net TZS","Receipt"],...(data.revenue?.table||[]).map(row=>[row.invoiceNumber,row.issuedAt,row.property,row.status,row.gross,row.commissionAmount,row.net,row.receiptNumber]));
  else if(tab==="bookings")rows.push(["Reference","Guest","Property","Arrival","Departure","Status","Owner amount TZS"],...(data.bookings?.table||[]).map(row=>[row.bookingReference||row.id,row.guestName,row.property,row.checkIn,row.checkOut,row.status,row.ownerBaseAmount]));
  else if(tab==="occupancy")rows.push(["Period","Occupancy estimate percent"],...(data.occupancy?.heat||[]).map(row=>[row.date,row.occupancy]),[],["Property","Net TZS"],...(data.occupancy?.byProperty||[]).map(row=>[row.title,row.net]));
  else if(tab==="customers")rows.push(["Nationality","Guests"],...(data.customers?.byNationality||[]).map(row=>[row.nationality,row.count]),[],["Guest","Stays","Spend TZS"],...(data.customers?.topCustomers||[]).map(row=>[row.name,row.stays,row.spend]));
  else {
    rows.push(["Type","Reference","Guest / group","Property","Arrival","Departure","Status","Rooms","Source","Recorded amount","Currency"]);
    for(const kind of ["bookings","external","groupStays","auctionClaims"] as const)for(const row of data.stays?.[kind]||[])rows.push([kind,row.bookingReference||row.reference||row.id,row.guestName||row.groupType||row.groupBooking?.groupType,typeof row.property==="string"?row.property:row.property?.title,row.checkIn||row.startDate||row.groupBooking?.checkIn,row.checkOut||row.endDate||row.groupBooking?.checkOut,row.status,row.bedsBlocked??row.rooms??row.roomsNeeded,row.source,kind==="bookings"?row.ownerBaseAmount:kind==="external"?row.amountPaid:undefined,kind==="bookings"?"TZS":row.currency]);
  }
  return "\ufeff"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
}
