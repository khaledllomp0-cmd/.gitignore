if (require('node:worker_threads').isMainThread)
    return module.exports = {
        pluginOptions: [
            {
                type: "Select",
                key: "eventDifficulty",
                selection: [
                    "Classic",
                    "Easy",
                    "Easy+",
                    "Intermediate",
                    "Intermediate+",
                    "Hard",
                    "Hard+",
                    "Expert",
                    "Expert+",
                    "Master",
                    "Master+",
                    "Archmaster"
                ],
                default: "4"
            },
            {
                type: "Checkbox",
                key: "lowValueChests",
                default: false
            },
            {
                type: "Checkbox",
                key: "noChests",
                default: false
            },
            {
                type: "Checkbox",
                key: "useFeather",
                default: false
            },
            {
                type: "Checkbox",
                key: "useCoin",
                default: false
            },
            {
                type: "Text",
                key: "commanderWhiteList",
                default: "1-99"
            },
            {
                type: "Text",
                key: "scoreShutoff"
            }
        ]

    }

const err = require("../../err.json")
const { spendSkip } = require("../../plugins/skips.js")
const { movementEvents, ClassTypes, castles, ClientCommands, AreaType, KingdomID } = require('../../protocols.js')
const { waitToAttack, getAttackInfo, assignUnit, getTotalAmountToolsFlank, getTotalAmountToolsFront, getAmountSoldiersFlank, getAmountSoldiersFront, getMaxUnitsInReinforcementWave } = require("../../plugins/attack/attack.js")
const { waitForCommanderAvailable, freeCommander, useCommander } = require("../../plugins/commander.js")
const { sendXT, waitForResult, xtHandler, events, playerInfo, botConfig } = require("../../ggeBot.js")

const pretty = require('pretty-time')


const pluginOptions = botConfig.plugins[require("path").basename(__filename).slice(0, -3)] ?? {}
const kingdomID = KingdomID.greatEmpire
const type = AreaType.alienCastle
const minTroopCount = 1000
const eventID = 71
let eventPoints = 0

let quit = false

if (parseInt(pluginOptions.eventScoreShutoff) <= 0)
    pluginOptions.eventScoreShutoff = Infinity

xtHandler.on("pep", obj => {
    if (obj.EID != eventID)
        return
    eventPoints = Number(obj.OP[0])
    if (eventPoints >= parseInt(pluginOptions.eventScoreShutoff)) {
        console.log("shuttingDownEvent", "scoreReached")
        quit = true
    }
})

events.on("eventStop", eventInfo => {
    if (eventInfo.EID != eventID)
        return

    if (quit)
        return

    console.log("shuttingDownEvent", "eventEnded")
    quit = true
})
events.on("eventStart", async eventInfo => {
    if (eventInfo.EID != eventID)
        return

    if (eventInfo.EDID == -1) {
        const eventDifficultyID =
            Number(eventsDifficulties.find(e =>
                ((pluginOptions.eventDifficulty)) == e.difficultyTypeID &&
                e.eventID == eventID)
                .difficultyID)

        await sendXT("sede", JSON.stringify({ EID: eventID, EDID: eventDifficultyID, C2U: 0 }))
        await waitForResult("sede", 1000 * 10)
        eventInfo.EDID = eventDifficultyID
    }
    let classic = false
    if (eventInfo.EDID == 0)
        classic = true

    const castle = castles.find(e => e.kingdomID == kingdomID && AreaType.mainCastle == e.areaInfo.type)

    const areas = (await ClientCommands.getAreaInfo(kingdomID,
                castle.areaInfo.x - 50, castle.areaInfo.y - 50,
                castle.areaInfo.x + 50, castle.areaInfo.y + 50)).areaInfo.filter(ai => ai.type == type)

    quit = false

    while (!quit) {
        const commander = await waitForCommanderAvailable(pluginOptions.commanderWhiteList)
        try {
            const attackInfo = await waitToAttack(async () => {
                const areaInfo = areas.shift()

                areas.push(areaInfo)

                const level = 70

                const attackerMeleeTroops = []
                const attackerRangeTroops = []
                const attackerEventTools = []
                const attackerWallEventTools = []
                const attackerGateEventTools = []
                const attackerShieldEventTools = []
                const attackerMoatEventTools = []

                const attackerWallTools = []
                const attackerShieldTools = []
                const attackerGateTools = []
                const attackerMoatTools = []
                const attackerWallwagons = []

                for (let i = 0; i < castle.unitInventory.length; i++) {
                    const unit = castle.unitInventory[i]

                    if (unit.amount <= 0)
                        continue
                    if (unit.unitInfo.wodID == 277)
                        continue

                    if (unit.unitInfo.amountPerWave != undefined)
                        continue

                    if (unit.unitInfo.clientUsageEventID && !unitInfo.clientUsageEventID.split(',').includes(`${eventID}`))
                        continue
                    // if(unit.unitInfo.filter(e => e[0].slotTypes.split(',').find(e => e == 9)) &&
                    //     unitInfo.effects.split(',').find(e => e.split('&')[0] == 29))
                    //         attackerWallwagons.push(unit)
                    else if (unit.unitInfo.fameBonus != undefined) {
                        if (unit.unitInfo.gateBonus)
                            attackerGateEventTools.push(unit)
                        else if (unit.unitInfo.moatBonus)
                            attackerMoatEventTools.push(unit)
                        else if (unit.unitInfo.wallBonus)
                            attackerWallEventTools.push(unit)
                        else if (unit.unitInfo.defRangeBonus)
                            attackerShieldEventTools.push(unit)
                        else
                            attackerEventTools.push(unit)
                    }
                    else if (
                        unit.unitInfo.toolCategory &&
                        unit.unitInfo.usageEventID == undefined &&
                        unit.unitInfo.allowedToAttack == undefined &&
                        unit.unitInfo.typ == 'Attack'
                    ) {
                        if (unit.unitInfo.gateBonus)
                            attackerGateTools.push(unit)
                        else if (unit.unitInfo.moatBonus)
                            attackerMoatTools.push(unit)
                        else if (unit.unitInfo.wallBonus)
                            attackerWallTools.push(unit)
                        else if (unit.unitInfo.defRangeBonus)
                            attackerShieldTools.push(unit)
                    }
                    else if (unit.unitInfo.fightType == 0) {
                        if (unit.unitInfo.role == "melee")
                            attackerMeleeTroops.push(unit)
                        else if (unit.unitInfo.role == "ranged")
                            attackerRangeTroops.push(unit)
                    }
                }

                let allTroopCount = 0

                attackerRangeTroops.forEach(e => allTroopCount += e.amount)
                attackerMeleeTroops.forEach(e => allTroopCount += e.amount)

                if (allTroopCount < minTroopCount)
                    throw "NO_MORE_TROOPS"

                attackerEventTools.sort((a, b) =>
                    Number(b.unitInfo.fameBonus) - Number(a.unitInfo.fameBonus))
                attackerGateEventTools.sort((a, b) =>
                    Number(b.unitInfo.fameBonus) - Number(a.unitInfo.fameBonus))
                attackerWallEventTools.sort((a, b) =>
                    Number(b.unitInfo.fameBonus) - Number(a.unitInfo.fameBonus))
                attackerShieldEventTools.sort((a, b) =>
                    Number(b.unitInfo.fameBonus) - Number(a.unitInfo.fameBonus))
                attackerMoatEventTools.sort((a, b) =>
                    Number(b.unitInfo.fameBonus) - Number(a.unitInfo.fameBonus))
                // attackerWallwagons.sort((a,b) => {
                //     b.effects.split(',').find(e => e.split('&')[0] == 29).split('&')[1] -
                //     a.effects.split(',').find(e => e.split('&')[0] == 29).split('&')[1]
                // })
                if (pluginOptions.lowValueChests) {
                    attackerEventTools.reverse()
                    attackerGateEventTools.reverse()
                    attackerWallEventTools.reverse()
                    attackerShieldEventTools.reverse()
                    attackerMoatEventTools.reverse()
                }

                attackerWallTools.sort((a, b) =>
                    Number(b.unitInfo.wallBonus) - Number(a.unitInfo.wallBonus))
                attackerShieldTools.sort((a, b) =>
                    Number(b.unitInfo.defRangeBonus) - Number(a.unitInfo.defRangeBonus))
                attackerGateTools.sort((a, b) =>
                    Number(b.unitInfo.gateBonus) - Number(a.unitInfo.gateBonus))
                attackerMoatTools.sort((a, b) =>
                    Number(b.unitInfo.moatBonus) - Number(a.unitInfo.moatBonus))

                attackerWallEventTools.push(...attackerWallTools)
                attackerShieldEventTools.push(...attackerShieldTools)
                attackerGateEventTools.push(...attackerGateTools)
                attackerMoatEventTools.push(...attackerMoatTools)

                await sendXT("adi", JSON.stringify({
                    SX: castle.areaInfo.x,
                    SY: castle.areaInfo.y,
                    TX: areaInfo.x,
                    TY: areaInfo.y,
                    KID: kingdomID
                }))

                const [obj2, r2] = await waitForResult("adi", 1000 * 10)

                if (r2 != 0)
                    return

                const commanderStats = commander.getEffects(type, obj2.AE)
                const attackInfo = getAttackInfo(kingdomID, castle, areaInfo, commander, level, undefined, pluginOptions, commanderStats.additionalWaves)

                const maxToolsFlank = getTotalAmountToolsFlank(level, commanderStats.additionalAttackToolAmountFlank)
                const maxToolsFront = getTotalAmountToolsFront(level)

                const maxTroopFront = getAmountSoldiersFront(level, commanderStats.attackUnitAmountFront)
                const maxTroopFlank = getAmountSoldiersFlank(level, commanderStats.attackUnitAmountFlank)

                attackInfo.A.forEach((wave, index) => {
                    let maxTools = maxToolsFlank
                    if (index == 0) {
                        wave.L.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 15 : 99
                            const tool = i == 0 ? attackerWallEventTools : attackerMoatEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })
                        maxTools = maxToolsFlank
                        wave.R.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 15 : 99
                            const tool = i == 0 ? attackerWallEventTools : attackerMoatEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })

                        maxTools = maxToolsFront
                        wave.M.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 15 :
                                i == 1 ? 15 : 99
                            const tool = i == 0 ? attackerWallEventTools :
                                i == 1 ? attackerGateEventTools : attackerMoatEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })

                        let maxTroops = maxTroopFlank

                        wave.L.U.forEach((unitSlot, i) =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        maxTroops = maxTroopFlank
                        wave.R.U.forEach((unitSlot, i) =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        maxTroops = maxTroopFront
                        wave.M.U.forEach((unitSlot, i) =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        return
                    }
                    else if (index == 1) {
                        wave.L.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 15 : 99
                            const tool = i == 0 ? attackerWallEventTools : attackerShieldEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })
                        maxTools = maxToolsFlank
                        wave.R.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 15 : 99
                            const tool = i == 0 ? attackerWallEventTools : attackerShieldEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })

                        maxTools = maxToolsFront
                        wave.M.T.forEach((unitSlot, i) => {
                            const desiredToolCount = i == 0 ? 10 :
                                i == 1 ? 10 : 99
                            const tool = i == 0 ? attackerWallEventTools :
                                i == 1 ? attackerGateEventTools : attackerShieldEventTools

                            maxTools -= assignUnit(unitSlot, tool, Math.min(maxTools, desiredToolCount))
                        })

                        let maxTroops = maxTroopFlank

                        wave.L.U.forEach(unitSlot =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        maxTroops = maxTroopFlank
                        wave.R.U.forEach(unitSlot =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))
                        maxTroops = maxTroopFront
                        wave.M.U.forEach(unitSlot =>
                            maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                                attackerMeleeTroops : attackerRangeTroops, maxTroops))

                        attackerMeleeTroops.sort((a, b) => Number(a.unitInfo.meleeAttack) - Number(b.unitInfo.meleeAttack))
                        attackerRangeTroops.sort((a, b) => Number(a.unitInfo.rangeAttack) - Number(b.unitInfo.rangeAttack))
                        return
                    }
                    else if (!pluginOptions.noChests) {
                        const selectTool = i => {
                            let tools = pluginOptions.eventWallToolsFirst ? [] : attackerEventTools
                            if (tools.length == 0) {
                                if (i == 0) {
                                    tools = attackerWallEventTools
                                    if (tools.length == 0)
                                        tools = attackerShieldEventTools
                                }
                                else if (i == 1) {
                                    tools = attackerShieldEventTools
                                    if (tools.length == 0)
                                        tools = attackerWallEventTools
                                }
                                if (i == 2) {
                                    tools = attackerGateEventTools
                                    if (tools.length == 0)
                                        tools = attackerWallEventTools
                                    if (tools.length == 0)
                                        tools = attackerShieldEventTools
                                }
                            }

                            return tools
                        }

                        wave.L.T.forEach(unitSlot =>
                            maxTools -= assignUnit(unitSlot, selectTool(0), maxTools))
                        maxTools = maxToolsFlank
                        wave.R.T.forEach(unitSlot =>
                            maxTools -= assignUnit(unitSlot, selectTool(1), maxTools))
                        maxTools = maxToolsFront
                        wave.M.T.forEach(unitSlot =>
                            maxTools -= assignUnit(unitSlot, selectTool(2), maxTools))
                    }

                    let maxTroops = maxTroopFlank

                    wave.L.U.forEach(unitSlot =>
                        maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                            attackerMeleeTroops : attackerRangeTroops, maxTroops))
                    maxTroops = maxTroopFlank
                    wave.R.U.forEach(unitSlot =>
                        maxTroops -= assignUnit(unitSlot, attackerRangeTroops.length <= 0 ?
                            attackerMeleeTroops : attackerRangeTroops, maxTroops))
                    maxTroops = maxTroopFront
                    wave.M.U.forEach(unitSlot =>
                        maxTroops -= assignUnit(unitSlot, attackerMeleeTroops.length <= 0 ?
                            attackerRangeTroops : attackerMeleeTroops, maxTroops))
                })

                let maxTroops = getMaxUnitsInReinforcementWave(playerInfo.level, level) +
                    Number(0 | commanderStats.attackUnitAmountReinforcementBonus) *
                    (1 + Number(0 | commanderStats.attackUnitAmountReinforcementBoost) / 100)
                attackInfo.RW.forEach((unitSlot, i) => {
                    let attacker = i & 1 ?
                        (attackerMeleeTroops.length > 0 ? attackerMeleeTroops : attackerRangeTroops) :
                        (attackerRangeTroops.length > 0 ? attackerRangeTroops : attackerMeleeTroops)

                    maxTroops -= assignUnit(unitSlot, attacker, maxTroops)
                })

                await sendXT("cra", JSON.stringify(attackInfo))

                let [obj, result] = await waitForResult("cra", 1000 * 10, (obj, result) => {
                    if (result != 0)
                        return true

                    if (obj.AAM.M.KID != kingdomID || obj.AAM.M.TA[1] != areaInfo.x || obj.AAM.M.TA[2] != areaInfo.y)
                        return false
                    return true
                })

                if (result != 0)
                    throw err[result]

                return obj
            })

            if (!attackInfo) {
                freeCommander(commander.lordID)
                continue
            }

            console.info("hittingTargetAttack", 'C', attackInfo.AAM.UM.L.VIS + 1, ' ', attackInfo.AAM.M.TA[1], ':', attackInfo.AAM.M.TA[2], " ", pretty(Math.round(1000000000 * Math.abs(Math.max(0, attackInfo.AAM.M.TT - attackInfo.AAM.M.PT))), 's'), "tillImpactAttack")
        } catch (e) {
            freeCommander(commander.lordID)
            console.warn(e)
            switch (e) {
                case "NO_MORE_TROOPS":
                    await new Promise(resolve => movementEvents.on("return", function self(/** @type {import("../../protocols.js").ClassTypes.Movement} */ movement) {
                        if (movement.kingdomID != kingdomID || movement.targetAttack.extraData[0] != castle.id)
                            return

                        movementEvents.off("return", self)
                        resolve()
                    }))
                    break
                case "LORD_IS_USED":
                    useCommander(commander.lordID)
                case "COOLING_DOWN":
                case "TIMED_OUT":
                case "MISSING_UNITS":
                case "CANT_START_NEW_ARMIES":
                case "NO_PLAYER_SPAWNED_YET":
                case "INVALID_POSITION":
                    break
                default:
                    console.error(e)
                    quit = true
            }
        }
    }
})